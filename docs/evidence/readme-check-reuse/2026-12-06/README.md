# README chart follow-up

The user requested less text, a different chart style and removal of the Mendix
comparison from README marketing. The Mendix chart and its benchmark numbers
were removed from README; underlying measured data and technical qualification
remain intact. Other original sections are preserved, with the requested
efficiency-chart section changed in place.

The new efficiency figure uses an executed candidate 2.3.0 measurement:
`docs/assets/benchmarks/chat-efficiency-2.3.0-2026-12-06.json`. There are 24
observations over four disposable host/entry-path arms. Both hosts produce
direct counts `[1,2,3,4,5,6]` and reuse counts `[1,1,1,2,2,2]`. The chart compares
check executions within each host, not two coding models or different kit
versions. There are no model calls or measured token/cost savings.

The initial two-bar design was rejected by the user. The replacement is a compact
line chart with direct end labels, zero in the vertical scale, a stepped reuse
series and a code-change marker at event four. The PNG, accessible SVG and HTML
are generated from recorded values by `scripts/docs/render-check-reuse.py`
using Matplotlib 3.11.2 and Arial glyph outlines. The diagram-design self-check
passes. Actual Chrome rendering at 960px and 375px has no page overflow; the HTML
keeps a local scroll container on mobile and README image scaling is previewed.

The source protocol is deterministic and executes real local regression
commands. These counts qualify evidence reuse; they do not establish live-model
productivity or universal savings. Historic figures and raw runs are retained.
