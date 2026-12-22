<?php
/**
 * Plugin Name: Dunham Site Polish
 * Description: Small speed, layout and readability fixes for the public Dunham HVAC pages. The site's own files are not changed: turn this off and every page is exactly as it was.
 * Version: 1.1.2
 * Author: Dunham HVAC
 * Requires PHP: 7.4
 */
if (!defined('ABSPATH')) { exit; }
// Requests with a time limit.
const DSP_FETCH = <<<'JS'
window.dspFetch=function(u,ms,o){o=o||{};if(window.AbortController){var c=new AbortController();o.signal=c.signal;setTimeout(function(){c.abort()},ms)}return fetch(u,o)};
JS;
function dsp_path() { return (string) parse_url(isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '', PHP_URL_PATH); }
// Swaps one line of the page's own script for a fixed one. If the line is not there (the site was updated), nothing changes.
function dsp_swap($html, $from, $to) {
  $re = '~' . str_replace(' ', '\s+', preg_quote($from, '~')) . '~u';
  $new = preg_replace_callback($re, function () use ($to) { return $to; }, $html, 1);
  return $new === null ? $html : $new;
}
// Forecast and city search: the National Weather Service and Zippopotam (already used for ZIP codes) in place of Open-Meteo. All three spots must be there, or the page keeps its own forecast.
// Replaces page code whatever its line breaks are. All of a group or none of it.
function dsp_group($html, $pairs) {
  $n = $html;
  foreach ($pairs as $from => $to) {
    $n = preg_replace_callback('~' . preg_replace('/\s+/', '\s+', preg_quote($from, '~')) . '~', function () use ($to) { return $to; }, $n, 1, $c);
    if ($n === null || $c !== 1) { return $html; }
  }
  return $n;
}
function dsp_late($n) {
  // A city search shows its forecast as soon as it has it, and a second search during the first one takes over instead of being mixed up with it.
  $n = dsp_group($n, [
    'if (busy) return; busy = true;' => 'if (busy && window.dspFor === loc) return; busy = true; window.dspFor = loc; var me = window.dspRun = (window.dspRun || 0) + 1;',
    'if (!lastOk && loc.name) ff.then(function (f) { setTimeout(function () { if (all1 || lastOk) return;' => 'if ((!lastOk || window.dspShown !== loc) && loc.name) ff.then(function (f) { setTimeout(function () { if (all1 || me !== window.dspRun) return;',
    'undefined, null); }, 1200);' => 'undefined, null); }, 600);',
    '.then(function (res) { if (!loc.name && res[2]' => '.then(function (res) { if (me !== window.dspRun) return; window.dspShown = loc; if (res[0].late) res[0].late.then(function (f2) { if (me !== window.dspRun) return; if (app) { renderFull(f2, res[1], res[2]); if (window.__wxSnow) window.__wxSnow(f2, res[1]); } if (mini) renderMini(f2, res[1], res[2]); }).catch(function () {}); if (!loc.name && res[2]',
    '.catch(function () { if (window.dspUS) {' => '.catch(function () { if (me !== window.dspRun) return; if (window.dspUS) {',
    '.then(function () { busy = false; })' => '.then(function () { if (me === window.dspRun) busy = false; })',
  ]);
  // Late at night the day's own high may not be published any more: show tonight's low alone instead of a wrong high.
  return dsp_group($n, [
    '[["High / Low", r(d.temperature_2m_max[0])' => '[d.nohi ? ["Low tonight", r(d.temperature_2m_min[0]) + "°"] : ["High / Low", r(d.temperature_2m_max[0])',
    'var mean = (d.temperature_2m_max[0] + d.' => 'var mean = (d.temperature_2m_max[d.nohi && d.time.length > 1 ? 1 : 0] + d.',
    'el("span", "hi", r(d.temperature_2m_max[i]) + "°")' => 'el("span", "hi", d.nohi && !i ? "" : r(d.temperature_2m_max[i]) + "°")',
    'if (swing >= 15)' => 'if (!d.nohi && swing >= 15)',
    '" · High " + r(d.temperature_2m_max[0]) + "° / Low "' => '(d.nohi ? " · Low tonight " : " · High " + r(d.temperature_2m_max[0]) + "° / Low ")',
  ]);
}
function dsp_nws($html) {
  $n = preg_replace('~function fetchForecast\(l\) \{.*?forecast_days=7"\);\s*\}~s', 'function fetchForecast(l) { return dspNws(l); }', $html, 1, $a);
  $n = preg_replace('~function wmo\(code, isDay\) \{~', '$0 if (code && code.t) return code;', (string) $n, 1, $b);
  $n = preg_replace('~getJSON\("https://geocoding-api\.open-meteo\.com[^"]*"\s*\+\s*encodeURIComponent\(v\.split\(","\)\[0\]\)\)~', 'dspCity(v)', (string) $n, 1, $c);
  $js = @file_get_contents(__DIR__ . (isset($_GET['dsp']) ? '/wx.js' : '/wx-old.js'));
  if (!$n || !$js || $a + $b + $c !== 3) { return $html; }
  $n = str_replace(['pr >= 20 ? pr + "% rain" : dw.t', '"Rain is likely "'], ['pr >= 20 ? pr + (dw.i === "snow" ? "% snow" : "% rain") : dw.t', '(d.weather_code[rainDay].i === "snow" ? "Snow" : "Rain") + " is likely "'], $n);
  // A saved place outside the United States has no forecast here: go back to the first place instead of failing for good.
  $n = str_replace('document.documentElement.classList.add("dsp-wx-off");', 'if (window.dspUS) { window.dspUS = 0; if (loc !== DEFAULT_LOC) { loc = DEFAULT_LOC; saveLoc(loc); setTimeout(refresh, 50); return; } } document.documentElement.classList.add("dsp-wx-off");', $n);
  $n = str_replace(['/open-meteo/.test(url) ? 12000 : 7000', '- Forecast: Open-Meteo', 'Place search: Open-Meteo geocoding /', 'so try a city name or a ZIP code.'], ['7000', '- Forecast: U.S. National Weather Service', 'Place search:', 'so try a city and state or a ZIP code.'], $n);
  $n = preg_replace('~Forecast data comes from Open-Meteo, and alerts and forecast discussions come from the U\.S\. National Weather Service \(weather\.gov\)\.~', 'The forecast, alerts and forecast discussions come from the U.S. National Weather Service (weather.gov).', $n) ?: $n;
  if (isset($_GET['dsp'])) { $n = dsp_late($n); }
  return preg_replace_callback('#</head>#i', function () use ($js) { return '<script>' . $js . '</script></head>'; }, $n, 1);
}
function dsp_add($html) {
  $html = (string) $html; $orig = $html;
  if (stripos($html, '</head>') === false || stripos($html, '</body>') === false) { return $html; }
  // Weather: every request has a time limit, the forecast shows without waiting for the slower alerts, a failed check never reads as "no alerts", and the most severe alert comes first.
  $html = dsp_swap($html, 'function getJSON(url) { return fetch(url).then(', 'function getJSON(url) { return dspFetch(url, /open-meteo/.test(url) ? 12000 : 7000).then(');
  $html = dsp_swap($html, 'return j.features || []; }).catch(function () { return null; });', 'return j.features || []; }).catch(function (e) { return /HTTP 4/.test(e && e.message) ? null : false; });');
  $html = dsp_swap($html, 'return (rank[x.properties.severity] || 4) - (rank[y.properties.severity] || 4);', 'var ra = rank[x.properties.severity], rb = rank[y.properties.severity]; return (ra === undefined ? 4 : ra) - (rb === undefined ? 4 : rb);');
  $html = dsp_swap($html, 'if (alerts === null) { var u =', 'if (alerts === undefined) { al.appendChild(el("div", "calm", "Checking for weather alerts\u2026")); } else if (alerts === false) { al.appendChild(el("div", "calm", "We couldn\u2019t check for weather alerts just now. Please see weather.gov for official alerts.")); } else if (alerts === null) { var u =');
  $html = dsp_swap($html, ': "No active alerts");', ': alerts === undefined ? "Checking for alerts\u2026" : alerts ? "No active alerts" : "Alerts not available right now");');
  $html = dsp_swap($html, 'Promise.all([fetchForecast(loc), fetchAlerts(loc), fetchDiscussion(loc)])', 'var ff = fetchForecast(loc); var al1 = fetchAlerts(loc), dd1 = app || !loc.name ? fetchDiscussion(loc) : null, all1 = false; if (!lastOk && loc.name) ff.then(function (f) { setTimeout(function () { if (all1 || lastOk) return; if (app) renderFull(f, undefined, null); if (mini) renderMini(f, undefined, null); }, 1200); }).catch(function () {}); Promise.all([ff, al1, dd1]).then(function () { all1 = true; }, function () { all1 = true; }); Promise.all([ff, al1, dd1])');
  $html = dsp_swap($html, 'if (!retried) { retried = true; setTimeout(refresh, 4000); }', 'document.documentElement.classList.add("dsp-wx-off"); clearTimeout(window.dspWx); window.dspWx = setTimeout(refresh, retried ? 60000 : 4000); retried = true;');
  $html = dsp_swap($html, 'if (mini) { clear(mini); var sp =', 'if (mini && !lastOk) { clear(mini); var sp =');
  // Weather map: changing the layer or the city no longer adds steps to the Back button, and the map can't put up message boxes of its own.
  $html = dsp_swap($html, 'mapKey = key; frame.src = mapSrc();', 'mapKey = key; if (frame.getAttribute("src")) { var nf = frame.cloneNode(false); nf.src = mapSrc(); frame.parentNode.replaceChild(nf, frame); } else frame.src = mapSrc();');
  $html = str_replace('<iframe id="wxMapFrame"', '<iframe id="wxMapFrame" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"', $html);
  // Headlines: a time limit, and it really does try again soon after a failure.
  $html = dsp_swap($html, 'fetch("api/news").then(', 'dspFetch("api/news", 15000).then(');
  $html = dsp_swap($html, '.catch(function () { if (full && !data) status(', '.catch(function () { document.documentElement.classList.add("dsp-news-off"); clearTimeout(window.dspNews); window.dspNews = setTimeout(load, data ? 120000 : 15000); if (full && !data) status(');
  // Forms: on a dead connection "Sending" gives up after 30 seconds and offers the email instead.
  $html = dsp_swap($html, 'fetch("/__c", {', 'dspFetch("/__c", 30000, {');
  // The two boxes that fill in later keep their size while they load.
  $html = preg_replace('~(<div[^>]*\bid="(wxMini|newsMini)"[^>]*>\s*<span)(?![^>]*\bclass=)~', '$1 class="dsp-sk $2-sk"', $html, 2) ?: $html;
  if (strpos($html, 'function fetchForecast(l)') !== false) { $html = dsp_nws($html); }
  $html = str_replace('Open-Meteo, the National Weather Service and Zippopotam.us', 'The National Weather Service and Zippopotam.us', $html);
  $css = @file_get_contents(__DIR__ . '/polish.css'); $js = @file_get_contents(__DIR__ . '/polish.js');
  $head = '<script>document.documentElement.classList.add("dsp-wait");' . DSP_FETCH . '</script><style id="dsp-css">' . $css . '</style></head>';
  $html = preg_replace_callback('#</head>#i', function () use ($head) { return $head; }, $html, 1);
  $at = strripos($html, '</body>');
  $html = substr($html, 0, $at) . '<script id="dsp-js">' . $js . '</script>' . substr($html, $at);
  if (strlen($html) < strlen($orig)) { return $orig; } // anything unexpected: send the page as it was
  if (!headers_sent()) { header_remove('Content-Length'); header_remove('ETag'); }
  return $html;
}
if (isset($_SERVER['REQUEST_METHOD']) && $_SERVER['REQUEST_METHOD'] === 'GET' && preg_match('#^/(?:[a-z0-9-]+\.html)?$#i', dsp_path())) { ob_start('dsp_add'); }
// Test page: shows the site's own public pages side by side at phone size. Only with the key, never listed.
add_action('plugins_loaded', function () {
  if (!isset($_GET['dsp-lab']) || !is_string($_GET['dsp-lab']) || !hash_equals('bed3be00db820382eb2054b387e64e65c38255013b5d956dc8fb52288d782cd0', hash('sha256', $_GET['dsp-lab']))) { return; }
  nocache_headers(); header('Content-Type: text/html; charset=utf-8'); header('X-Robots-Tag: noindex, nofollow');
  echo '<!doctype html><meta name="robots" content="noindex"><title>Test page</title><style>body{margin:0;font:12px monospace;background:#888}#f{display:flex;gap:6px;align-items:flex-start;flex-wrap:wrap}iframe,object{border:0;background:#fff;flex:none}pre{white-space:pre-wrap;word-break:break-all;background:#fff;margin:0;padding:6px}</style><div id="f"></div><pre id="o"></pre><script>' . file_get_contents(__DIR__ . '/lab.js') . '</script>'; exit;
}, -100);
