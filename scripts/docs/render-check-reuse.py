"""Render the README comparison from measured check executions, not model usage.

Optional documentation dependency: matplotlib==3.11.2.
"""
from pathlib import Path
import io
import json
import xml.etree.ElementTree as ET

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'docs/assets/benchmarks'
SOURCE = OUT / 'chat-efficiency-2.3.0-2026-12-06.json'
data = json.loads(SOURCE.read_text())
series = {}
for arm in ['direct-verifier', 'session-aware']:
    rows = [row for row in data['rows'] if row['arm'] == arm]
    assert len(rows) == 2 and {row['adapter'] for row in rows} == {'codex', 'claude'}
    values = [[point['cumulative_check_runs'] for point in row['observations']] for row in rows]
    assert values[0] == values[1], 'Host results differ; do not merge the series.'
    assert all(point['status'] == 'PASSED' for row in rows for point in row['observations'])
    assert all(len(row['observations']) == data['protocol']['events_per_arm'] for row in rows)
    series[arm] = values[0]
change = data['protocol']['candidate_change_event'] - 1
assert series['session-aware'][change] > series['session-aware'][change - 1], 'Changed code must be rechecked.'
direct, reuse = [series[arm][-1] for arm in ['direct-verifier', 'session-aware']]
avoided = direct - reuse
assert avoided >= 0
slug = 'check-reuse-2026-12-06'
title = f'{avoided} duplicate checks avoided'
description = (f'In each measured host fixture, {data["protocol"]["events_per_arm"]} completion events '
               f'execute {direct} checks directly and {reuse} with evidence reuse, '
               f'including a fresh check after code changes at event {change + 1}. No model calls.')
PAPER, INK, MUTED, ACCENT = '#f5f5f5', '#2d3142', '#4f5d75', '#bf4520'
plt.rcParams.update({'font.family': 'Arial', 'font.size': 18, 'svg.fonttype': 'path',
                     'svg.hashsalt': slug})
fig, ax = plt.subplots(figsize=(80 / 9, 40 / 9), facecolor=PAPER)
fig.subplots_adjust(left=.10, right=.83, top=.68, bottom=.24)
fig.text(.06, .88, title, fontsize=26, color=INK)
ax.set_facecolor(PAPER)
events = list(range(1, data['protocol']['events_per_arm'] + 1))
ax.plot(events, series['direct-verifier'], color=MUTED, linewidth=2, linestyle='--')
ax.step(events, series['session-aware'], where='post', color=ACCENT, linewidth=3)
ax.scatter(events, series['session-aware'], color=ACCENT, s=24, zorder=3)
ax.set_xlim(1, events[-1] + .6)
ax.set_ylim(0, max(direct, reuse) + .7)
ax.set_yticks([0, 3, 6])
ax.set_xticks([1, change + 1, events[-1]], ['1', f'{change + 1}\nCode changed', str(events[-1])])
ax.tick_params(length=0, pad=10, labelcolor=MUTED, labelsize=14)
ax.grid(axis='y', color='#d9dcdf', linewidth=.6)
for spine in ax.spines.values():
    spine.set_visible(False)
ax.text(events[-1] + .15, direct, f'Direct {direct}', va='center', fontsize=18, color=INK)
ax.text(events[-1] + .15, reuse, f'Reuse {reuse}', va='center', fontsize=18, color=INK)
fig.text(.10, .73, 'Check runs', fontsize=14, color=MUTED)
fig.text(.10, .035, 'Completion events', fontsize=14, color=MUTED)
buffer = io.StringIO()
fig.savefig(buffer, format='svg', metadata={'Date': None, 'Creator': 'AI Agent Kit / Matplotlib'})
svg = buffer.getvalue()[buffer.getvalue().index('<svg'):]
node = ET.fromstring(svg)
node.set('viewBox', '0 0 640 320')
node.attrib.pop('width', None)
node.attrib.pop('height', None)
node.set('role', 'img')
node.set('aria-labelledby', f'{slug}-title {slug}-desc')
ns = '{http://www.w3.org/2000/svg}'
for index, (tag, value) in enumerate([('title', title), ('desc', description)]):
    element = ET.Element(ns + tag, {'id': f'{slug}-{tag}'})
    element.text = value
    node.insert(index, element)
ET.register_namespace('', 'http://www.w3.org/2000/svg')
ET.register_namespace('xlink', 'http://www.w3.org/1999/xlink')
svg = ET.tostring(node, encoding='unicode')
html = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title>
<style>body{{margin:0;background:{PAPER}}}.diagram-container{{width:100%;overflow-x:auto}}svg{{display:block;width:100%;min-width:640px}}@media print{{svg{{min-width:0}}.diagram-container{{overflow:visible}}}}</style></head>
<body><main class="diagram-container">{svg}</main></body></html>'''
(OUT / f'{slug}.html').write_text(html)
fig.savefig(OUT / f'{slug}.png', dpi=144, facecolor=PAPER)
plt.close(fig)
