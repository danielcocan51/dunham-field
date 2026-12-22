# Dunham Site Polish (dunhamhvac.com)
A small WordPress plugin that sits on top of the public pages. It changes no page, post or setting: turn it off in Plugins and every page is exactly as it was.

- Transitions follow the scroll speed: slow scrolling shows them, fast scrolling never lands on blank space.
- Weather and news have time limits, hold their place while loading, and try again by themselves. A failed check never reads as "no alerts", and the most severe alert comes first.
- The quote and contact forms stop waiting after 30 seconds and offer the email instead.
- Phone layout: shorter service list, footer in two columns, bigger tap areas.

Some fixes swap one line of the page's own script (`dsp_swap`). If the site plugin is updated and a line is gone, that fix is skipped and the page still works.
`dunham-site-polish.zip` is the installable copy.
