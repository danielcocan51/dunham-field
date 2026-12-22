<?php
/**
 * Plugin Name: Dunham Site Polish
 * Description: Small speed, layout and readability fixes for the public Dunham HVAC pages. The site's own files are not changed: turn this off and every page is exactly as it was.
 * Version: 0.1.2
 * Author: Dunham HVAC
 * Requires PHP: 7.4
 */
if (!defined('ABSPATH')) { exit; }
const DSP_LIVE = false; // false: only a page opened with ?dsp=1 is changed
function dsp_path() { return (string) parse_url(isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '', PHP_URL_PATH); }
function dsp_add($html) {
  if (stripos((string) $html, '</head>') === false || stripos($html, '</body>') === false) { return $html; }
  $css = @file_get_contents(__DIR__ . '/polish.css'); $js = @file_get_contents(__DIR__ . '/polish.js');
  if ($css) { $html = preg_replace_callback('#</head>#i', function () use ($css) { return '<style id="dsp-css">' . $css . '</style></head>'; }, $html, 1); }
  if ($js) { $html = preg_replace_callback('#</body>(?!.*</body>)#is', function () use ($js) { return '<script id="dsp-js">' . $js . '</script></body>'; }, $html, 1); }
  if (!headers_sent()) { header_remove('Content-Length'); header_remove('ETag'); }
  return $html;
}
if ((DSP_LIVE || isset($_GET['dsp'])) && isset($_SERVER['REQUEST_METHOD']) && $_SERVER['REQUEST_METHOD'] === 'GET' && preg_match('#^/(?:[a-z0-9-]+\.html)?$#i', dsp_path())) { ob_start('dsp_add'); }
// Test page: shows the site's own public pages side by side at phone size. Only with the key, never listed.
add_action('plugins_loaded', function () {
  if (!isset($_GET['dsp-lab']) || !is_string($_GET['dsp-lab']) || !hash_equals('bed3be00db820382eb2054b387e64e65c38255013b5d956dc8fb52288d782cd0', hash('sha256', $_GET['dsp-lab']))) { return; }
  nocache_headers(); header('Content-Type: text/html; charset=utf-8'); header('X-Robots-Tag: noindex, nofollow');
  echo '<!doctype html><meta name="robots" content="noindex"><title>Test page</title><style>body{margin:0;font:12px monospace;background:#888}#f{display:flex;gap:6px;align-items:flex-start;flex-wrap:wrap}iframe{border:0;background:#fff;flex:none}pre{white-space:pre-wrap;word-break:break-all;background:#fff;margin:0;padding:6px}</style><div id="f"></div><pre id="o"></pre><script>' . file_get_contents(__DIR__ . '/lab.js') . '</script>'; exit;
}, -100);
