<?php
// Runs the website plugin with a pretend WordPress. Usage: php plugin-test.php
define('ABSPATH', '/'); define('DAY_IN_SECONDS', 86400);
$O = $T = $H = $S = $sent = array(); $code = 200;
function get_option($k, $d = false) { global $O; return $O[$k] ?? $d; } function update_option($k, $v, $a = null) { global $O; $O[$k] = $v; } function delete_option($k) { global $O; unset($O[$k]); }
function get_transient($k) { global $T; return $T[$k] ?? false; } function set_transient($k, $v, $s) { global $T; $T[$k] = $v; } function delete_transient($k) { global $T; unset($T[$k]); }
function add_action($h, $f) { global $H; $H[$h][] = $f; } function register_activation_hook($f, $g) { global $H; $H['on'][] = $g; } function register_deactivation_hook($f, $g) { global $H; $H['off'][] = $g; } function wp_next_scheduled($h) { global $S; return $S[$h] ?? false; } function wp_schedule_single_event($t, $h) { global $S; $S[$h] = $t; } function wp_clear_scheduled_hook($h) { global $S; unset($S[$h]); }
function wp_json_encode($x) { return json_encode($x); } function is_wp_error($x) { return $x === null; } function wp_remote_post($u, $a) { global $sent, $code; $sent[] = array($u, $a); return $code ? array('c' => $code) : null; } function wp_remote_retrieve_response_code($r) { return $r['c']; }
class E { public $d; function __construct($d) { $this->d = $d; } function get_error_data() { return $this->d; } }
require __DIR__ . '/../wordpress/dunham-field-leads/dunham-field-leads.php';
update_option(DFL_KEY, 'sample-key'); $bad = 0; function ok($c, $m) { global $bad; if (!$c) { $bad++; echo "FAIL $m\n"; } }
function fire($h, $x = null) { global $H, $S; unset($S[$h]); foreach ($H[$h] as $f) { $f($x); } }
$mail = array('to' => 'a@example.com', 'subject' => 'Quote request: Office - Jo (951) 555-0190', 'message' => 'x');
fire('wp_mail_succeeded', array('subject' => 'Reset your password', 'message' => 'secret')); ok(!get_option(DFL_QUEUE), 'other mail is left alone');
fire('wp_mail_succeeded', $mail); fire('wp_mail_succeeded', $mail); ok(count(get_option(DFL_QUEUE)) === 1 && wp_next_scheduled(DFL_HOOK), 'a form waits once'); ok(count($sent) === 0, 'and never slows the visitor');
$code = 503; fire(DFL_HOOK); ok(count(get_option(DFL_QUEUE)) === 1 && wp_next_scheduled(DFL_HOOK) > time(), 'tried again later'); $code = 0; fire(DFL_HOOK); ok(count(get_option(DFL_QUEUE)) === 1, 'no connection, still kept'); $code = 200; fire(DFL_HOOK); ok(!get_option(DFL_QUEUE) && !wp_next_scheduled(DFL_HOOK), 'gone once Field has it');
ok($sent[0][1]['headers']['x-form-key'] === 'sample-key' && json_decode($sent[0][1]['body'], true)['subject'] === $mail['subject'], 'the copy is right');
foreach (array('[URGENT] Quote request: Office', '[TEST] Quote request: x', 'URGENT - Quote request: x', 'Website message from Sam') as $s) { ok(dfl_is_form($s), $s); } ok(!dfl_is_form('Re: Quote request: x'), 'a reply is not a form');
fire('wp_mail_failed', new E(array('subject' => 'Website message from Sam', 'message' => 'y'))); ok(count(get_option(DFL_QUEUE)) === 1, 'a form whose email failed still arrives');
$q = get_option(DFL_QUEUE); foreach ($q as $k => $v) { $q[$k]['at'] = time() - 4 * 86400; } update_option(DFL_QUEUE, $q); $code = 503; fire(DFL_HOOK); ok(!get_option(DFL_QUEUE), 'dropped after 3 days'); fire('off');
foreach (array("\u{2019}", '&rsquo;', "'") as $a) { $h = dfl_privacy("<p>Last updated November 2, 2026</p><p>One. The website itself doesn{$a}t keep a copy. Two.</p><p>The website itself doesn{$a}t keep a copy.</p>"); ok(substr_count($h, 'We also save what you send') === 2 && !strpos($h, 'keep a copy') && strpos($h, 'December 21, 2026') && strpos($h, 'One. We') && strpos($h, 'it. Two.'), 'privacy line ' . $a); }
ok(dfl_privacy('<p>Other page. Last updated November 2, 2026</p>') === '<p>Other page. Last updated November 2, 2026</p>', 'other pages are left alone');
ok(get_option(DFL_LINKED) === 1, 'knows it is linked after the first good answer'); delete_option(DFL_KEY); $n0 = count($sent); fire('on'); $k = get_option(DFL_KEY); ok(strlen($k) === 64 && !get_option(DFL_LINKED), 'makes its own key'); fire('on'); ok(get_option(DFL_KEY) === $k, 'and keeps it'); $code = 200; fire(DFL_HOOK); $b = json_decode($sent[$n0][1]['body'], true); ok(strpos($b['subject'], '[TEST]') === 0 && !get_option(DFL_QUEUE), 'turning it on sends one test');
echo $bad ? "$bad FAILED\n" : "All plugin checks passed\n"; exit($bad ? 1 : 0);
