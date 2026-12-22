<?php
/**
 * Plugin Name: Dunham Field Leads
 * Description: Sends a copy of each Request a Quote and Contact form to the Sales screen in Dunham HVAC Field. The emails the site already sends do not change.
 * Version: 1.0.0
 * Author: Dunham HVAC
 * Requires PHP: 7.4
 *
 * It only looks at the two form emails, right after the site has sent (or tried to send) them, so it can never stop or slow a form.
 * If Field cannot be reached, the copy waits here and is tried again for up to 3 days, then dropped. Once Field has it, nothing is kept.
 * The key lives in key.php, which is made for the release and is never in the public code.
 */
if (!defined('ABSPATH')) { exit; }
if (is_readable(__DIR__ . '/key.php')) { require_once __DIR__ . '/key.php'; }

const DFL_URL = 'https://ewhfdyasrnvrcicnorcv.supabase.co/functions/v1/sales/website';
const DFL_QUEUE = 'dunham_field_leads_queue';
const DFL_HOOK = 'dunham_field_leads_send';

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
  if (!wp_next_scheduled(DFL_HOOK)) { wp_schedule_single_event(time(), DFL_HOOK); }
}
add_action('wp_mail_succeeded', 'dfl_take');
add_action('wp_mail_failed', function ($e) { if (is_object($e) && method_exists($e, 'get_error_data')) { dfl_take($e->get_error_data()); } });

function dfl_send() {
  if (get_transient('dfl_lock')) { return; } set_transient('dfl_lock', 1, 120);
  $q = get_option(DFL_QUEUE, array()); $n = 0;
  if (is_array($q) && defined('DFL_KEY') && DFL_KEY) {
    foreach ($q as $id => $x) {
      if (++$n > 10) { break; }
      $r = wp_remote_post(DFL_URL, array('timeout' => 15, 'redirection' => 0, 'headers' => array('Content-Type' => 'application/json', 'x-form-key' => DFL_KEY), 'body' => wp_json_encode(array('id' => $id, 'subject' => $x['subject'], 'message' => $x['message']))));
      $code = is_wp_error($r) ? 0 : (int) wp_remote_retrieve_response_code($r);
      $now = get_option(DFL_QUEUE, array()); // a form may have come in while this one was on its way
      if (($code >= 200 && $code < 300) || $code === 400 || $code === 413 || time() - $x['at'] > 3 * DAY_IN_SECONDS) { unset($now[$id]); } elseif (isset($now[$id])) { $now[$id]['tries'] = $x['tries'] + 1; }
      update_option(DFL_QUEUE, $now, false);
    }
  }
  delete_transient('dfl_lock');
  $left = get_option(DFL_QUEUE, array());
  if ($left && !wp_next_scheduled(DFL_HOOK)) { $t = min(array_column($left, 'tries')); wp_schedule_single_event(time() + ($t < 1 ? 30 : ($t < 4 ? 300 : 3600)), DFL_HOOK); }
}
add_action(DFL_HOOK, 'dfl_send');
register_deactivation_hook(__FILE__, function () { wp_clear_scheduled_hook(DFL_HOOK); delete_option(DFL_QUEUE); delete_transient('dfl_lock'); });
