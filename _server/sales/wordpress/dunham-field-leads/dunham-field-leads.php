<?php
/**
 * Plugin Name: Dunham Field Leads
 * Description: Sends a copy of each Request a Quote and Contact form to the Sales screen in Dunham HVAC Field. The emails the site already sends do not change.
 * Version: 1.0.1
 * Author: Dunham HVAC
 * Requires PHP: 7.4
 *
 * It only looks at the two form emails, right after the site has sent (or tried to send) them, so it can never stop or slow a form.
 * If Field cannot be reached, the copy waits here and is tried again for up to 3 days, then dropped. Once Field has it, nothing is kept.
 * It also keeps the privacy page true: the sentence that said no copy is kept now says where the copy goes. Turning the plugin off puts it back.
 * The website makes its own key the first time this is turned on and keeps it here. Field stores only the key's fingerprint.
 */
if (!defined('ABSPATH')) { exit; }

const DFL_URL = 'https://ewhfdyasrnvrcicnorcv.supabase.co/functions/v1/sales/website';
const DFL_QUEUE = 'dunham_field_leads_queue';
const DFL_HOOK = 'dunham_field_leads_send';
const DFL_KEY = 'dunham_field_leads_key';
const DFL_LINKED = 'dunham_field_leads_linked';

function dfl_is_form($subject) {
  return (bool) preg_match('/^(\[[^\]]{1,40}\]\s*)*(\[?URGENT\]?\s*-\s*)?(\[[^\]]{1,40}\]\s*)*(Quote request:|Website message from )/i', trim((string) $subject));
}
function dfl_take($mail) {
  if (!is_array($mail) || empty($mail['subject']) || empty($mail['message']) || !dfl_is_form($mail['subject'])) { return; }
  $s = substr((string) $mail['subject'], 0, 500); $m = substr((string) $mail['message'], 0, 20000); $id = md5($s . '|' . $m);
  $q = get_option(DFL_QUEUE, array()); if (!is_array($q)) { $q = array(); }
  if (isset($q[$id])) { return; }
  $q[$id] = array('subject' => $s, 'message' => $m, 'at' => time(), 'tries' => 0);
  if (count($q) > 100) { $q = array_slice($q, -100, null, true); }
  update_option(DFL_QUEUE, $q, false);
  if (!wp_next_scheduled(DFL_HOOK)) { wp_schedule_single_event(time() + 60, DFL_HOOK); }
  if (!has_action('shutdown', 'dfl_now')) { add_action('shutdown', 'dfl_now', 999); }
}
// Send right after the visitor has their answer, so a lead does not wait for the next page visit. Where the server cannot let the visitor go first, the timer above does it.
function dfl_now() {
  if (!function_exists('fastcgi_finish_request')) { return; }
  ignore_user_abort(true); fastcgi_finish_request(); dfl_send();
}
add_action('wp_mail_succeeded', 'dfl_take');
add_action('wp_mail_failed', function ($e) { if (is_object($e) && method_exists($e, 'get_error_data')) { dfl_take($e->get_error_data()); } });

function dfl_send() {
  if (get_transient('dfl_lock')) { return; } set_transient('dfl_lock', 1, 120);
  $q = get_option(DFL_QUEUE, array()); $n = 0; $key = (string) get_option(DFL_KEY, '');
  if (is_array($q) && $key !== '') {
    foreach ($q as $id => $x) {
      if (++$n > 10) { break; }
      $r = wp_remote_post(DFL_URL, array('timeout' => 15, 'redirection' => 0, 'headers' => array('Content-Type' => 'application/json', 'x-form-key' => $key), 'body' => wp_json_encode(array('id' => $id, 'subject' => $x['subject'], 'message' => $x['message']))));
      $code = is_wp_error($r) ? 0 : (int) wp_remote_retrieve_response_code($r);
      if ($code >= 200 && $code < 300 && !get_option(DFL_LINKED)) { update_option(DFL_LINKED, 1, false); }
      $now = get_option(DFL_QUEUE, array()); // a form may have come in while this one was on its way
      if (($code >= 200 && $code < 300) || $code === 400 || $code === 413 || time() - $x['at'] > 3 * DAY_IN_SECONDS) { unset($now[$id]); } elseif (isset($now[$id])) { $now[$id]['tries'] = $x['tries'] + 1; }
      update_option(DFL_QUEUE, $now, false);
    }
  }
  delete_transient('dfl_lock');
  $left = get_option(DFL_QUEUE, array());
  if (!$left) { wp_clear_scheduled_hook(DFL_HOOK); }
  if ($left && !wp_next_scheduled(DFL_HOOK)) { $t = min(array_column($left, 'tries')); wp_schedule_single_event(time() + ($t < 1 ? 30 : ($t < 4 ? 300 : 3600)), DFL_HOOK); }
}
add_action(DFL_HOOK, 'dfl_send');
// Turning it on sends one marked test through, with no email, so the connection can be checked in Field under Website forms.
register_activation_hook(__FILE__, function () {
  if (!get_option(DFL_KEY)) { update_option(DFL_KEY, bin2hex(random_bytes(32)), false); delete_option(DFL_LINKED); }
  dfl_take(array('subject' => '[TEST] Website message from Dunham Field Leads', 'message' => "Name: Connection check\nPhone:\nEmail:\nMessage:\nThe website reached Field on " . gmdate('Y-m-d H:i:s') . " UTC.\n"));
});
// Until Field knows this site, /?dunham-field-link=1 shows the key's fingerprint (never the key), so it can be entered in Field.
add_action('plugins_loaded', function () {
  if (!isset($_GET['dunham-field-link'])) { return; }
  $k = (string) get_option(DFL_KEY, ''); nocache_headers(); header('Content-Type: text/plain; charset=utf-8'); header('X-Robots-Tag: noindex');
  echo get_option(DFL_LINKED) ? 'Linked to Field.' : ($k === '' ? 'Not set up.' : 'Fingerprint ' . hash('sha256', $k)); exit;
}, -100);

// The privacy page.
function dfl_privacy($html) {
  $said = '/The website itself doesn(?:\x{2019}|&rsquo;|&#8217;|&#x2019;|&#039;|\')t keep a copy\./ui';
  $now = 'We also save what you send in our own customer system, hosted by Supabase, so we can answer you and keep track of your request. Only our team uses it.';
  $new = preg_replace($said, $now, (string) $html, -1, $n);
  if ($new === null || !$n) { return $html; }
  if (!headers_sent()) { header_remove('Content-Length'); header_remove('ETag'); header_remove('Last-Modified'); }
  return preg_replace('/Last updated November 2, 2026/', 'Last updated December 21, 2026', $new);
}
if (preg_match('#^/privacy-policy(\.html)?/?$#i', (string) parse_url(isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '', PHP_URL_PATH))) { ob_start('dfl_privacy'); }
register_deactivation_hook(__FILE__, function () { wp_clear_scheduled_hook(DFL_HOOK); delete_option(DFL_QUEUE); delete_transient('dfl_lock'); });
