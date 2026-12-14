from pathlib import Path
import json,hashlib
repo=Path('/private/tmp/ai-agent-kit-mendix-workflow-20261205');p=repo/'docs/assets/benchmarks';k=Path('/private/tmp/aak-complex-migration-20261206/evaluator');c=Path('/private/tmp/aak-no-kit-parent-assessment');rows=[]
for name,paths in [('mendix-migrate',[k/'metrics-initial.json',k/'metrics-final-v5.json']),('without-kit',[c/'metrics-initial.json',c/'metrics-final.json'])]:
 points=[]
 for stage,file in zip(['first-runnable','after-repair'],paths):
  d=json.loads(file.read_text());assert d['scenarioPass']['denominator']==74 and d['featureCompletion']['denominator']==10
  points.append({'stage':stage,'passed':d['scenarioCounts']['PASSED'],'failed':d['scenarioCounts']['FAILED'],'notRun':d['scenarioCounts']['NOT_RUN'],'verifiedFeatures':d['featureCompletion']['numerator'],'featureTotal':10,'total':74,'metricSha256':hashlib.sha256(file.read_bytes()).hexdigest()})
 rows.append({'workflow':name,'points':points})
data={'schema':1,'metric':'fully verified feature groups','manifestSha256':'f973d1fdad540d1d5e8bbabe604f6fceb8a492c4c87c7d090e81e8a3970434bc','series':rows,'scope':'One sequential nonrandomized educational-app comparison; two measured checkpoints, not elapsed time; different repair histories; no speed/cost/causal superiority claim. Initial kit independence NOT_RUN; initial control independence observed. Additional probes stay outside74.'};(p/'mendix-migration-comparison-2026-12-06.json').write_text(json.dumps(data,indent=2)+'\n')
kit,control=[r['points'] for r in rows];y=lambda v:400-23.2*v
slug='mendix-migration-comparison-2026-12-06'
svg=f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 520" role="img" aria-labelledby="{slug}-title {slug}-desc"><title id="{slug}-title">Mendix rebuilt and verified</title><desc id="{slug}-desc">Fully verified feature groups increased from6to10with mendix-migrate and8to10without the kit in one public-app benchmark; both final builds passed74of74scenarios.</desc>
<rect width="960" height="520" fill="#f5f5f5"/>
<g font-family="Arial, Helvetica, sans-serif" fill="#2d3142">
<text x="48" y="40" font-size="13" letter-spacing="2" fill="#4f5d75">FULL-STACK MIGRATION</text>
<text x="48" y="84" font-family="Georgia, serif" font-size="40">Mendix. Rebuilt.</text>
<text x="48" y="116" font-size="18" fill="#4f5d75">Next.js · FastAPI · PostgreSQL</text>
<text x="784" y="80" font-size="44" font-weight="600">74/74</text>
<text x="784" y="108" font-size="15" fill="#4f5d75">scenarios passed</text>
<text x="48" y="152" font-size="14" fill="#4f5d75">Verified feature groups</text>
'''
for v in [0,5,10]:svg+=f'<line x1="128" y1="{y(v):g}" x2="808" y2="{y(v):g}" stroke="#d5d7db" stroke-width="1"/><text x="104" y="{y(v)+6:g}" text-anchor="end" font-size="16" fill="#4f5d75">{v}</text>\n'
svg+=f'''<polyline points="208,{y(control[0]['verifiedFeatures']):g} 768,{y(control[1]['verifiedFeatures']):g}" fill="none" stroke="#4f5d75" stroke-width="3" stroke-dasharray="8 6"/>
<polyline points="208,{y(kit[0]['verifiedFeatures']):g} 768,{y(kit[1]['verifiedFeatures']):g}" fill="none" stroke="#bf4520" stroke-width="4"/>
<circle cx="208" cy="{y(kit[0]['verifiedFeatures']):g}" r="6" fill="#bf4520"/><circle cx="768" cy="168" r="6" fill="#bf4520"/>
<text x="160" y="270" font-size="19" font-weight="600">6/10</text>
<text x="160" y="204" font-size="19" font-weight="600">8/10</text>
<text x="784" y="164" font-size="19" font-weight="600">10/10</text>
<text x="208" y="436" text-anchor="middle" font-size="17">First build</text><text x="768" y="436" text-anchor="middle" font-size="17">After verification + fixes</text>
<line x1="208" y1="484" x2="240" y2="484" stroke="#bf4520" stroke-width="4"/><text x="252" y="490" font-size="17">mendix-migrate</text>
<line x1="552" y1="484" x2="584" y2="484" stroke="#4f5d75" stroke-width="3" stroke-dasharray="8 6"/><text x="596" y="490" font-size="17">Without kit</text>
</g></svg>'''
svg=svg.replace('from6to10with','from 6 to 10 with').replace('and8to10without','and 8 to 10 without').replace('passed74of74scenarios','passed 74 of 74 scenarios')
html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mendix migration comparison</title><style>body{margin:0;background:#f5f5f5}.diagram-container{width:100%;overflow-x:auto}svg{display:block;width:100%;min-width:960px}</style><div class="diagram-container">'+svg+'</div></html>'
(p/'mendix-migration-comparison-2026-12-06.html').write_text(html)
