'use strict';
// Regenerates examples/ from the planner engine so the committed exports always match the tool.
// Usage: node scripts/generate-examples.js
const fs = require('fs');
const path = require('path');
const load = require('../test/extract-engine');

const ROOT = path.join(__dirname, '..');
const e = load(path.join(ROOT, 'index.html'));

const SCENARIOS = [
  { dir: 'aws-three-tier', cloud: 'aws', addr: '10.0.0.0', pfx: 16, az: 3, futureAz: true, preset: 'Three tier (web, app, data)',
    about: 'AWS, 10.0.0.0/16, three Availability Zones plus a reserved fourth-zone slot, public /24, private /20 and database /24 per zone.' },
  { dir: 'aws-three-tier-regional-nat', cloud: 'aws', addr: '10.0.0.0', pfx: 16, az: 3, futureAz: true, nat: 'regional', preset: 'Three tier (web, app, data)',
    about: 'The three-tier plan with one Regional NAT gateway (November 2025) instead of one NAT gateway per zone: same subnets, one aws_nat_gateway with availability_mode = "regional", one private route table, no public subnet needed for NAT. Same price per active zone.' },
  { dir: 'aws-eks-cluster', cloud: 'aws', addr: '10.10.0.0', pfx: 16, az: 3, futureAz: false, preset: 'EKS cluster',
    about: 'AWS EKS, 10.10.0.0/16, three zones, /19 node-and-pod subnets (8,187 usable each, enough for ~270 m5.large nodes at 29 pods with the VPC CNI), /24 public, /26 database.' },
  { dir: 'aws-hub-firewall-tgw', cloud: 'aws', addr: '10.255.0.0', pfx: 20, az: 3, futureAz: false, preset: 'Hub (firewall + TGW)',
    about: 'AWS inspection hub, 10.255.0.0/20, three zones, /26 firewall and public subnets and /28 Transit Gateway attachment subnets.' },
  { dir: 'aws-by-hosts', cloud: 'aws', addr: '172.16.0.0', pfx: 16, az: 2, futureAz: true, growth: 50, preset: 'By hosts',
    about: 'AWS, sized by hosts: 50 web, 800 app and 20 database hosts per zone with 50% growth headroom, two zones plus a reserved third.' },
  { dir: 'azure-three-tier', cloud: 'azure', addr: '10.20.0.0', pfx: 16, az: 3, futureAz: false, preset: 'Three tier (web, app, data)',
    about: 'Azure, 10.20.0.0/16. Azure subnets span all zones, so each tier is one subnet; 5 addresses reserved per subnet.' },
  { dir: 'gcp-three-tier', cloud: 'gcp', addr: '10.30.0.0', pfx: 16, az: 3, futureAz: false, preset: 'Three tier (web, app, data)',
    about: 'Google Cloud, 10.30.0.0/16. Subnets are regional; 4 addresses reserved per subnet.' },
  { dir: 'aws-custom-subnet-names', cloud: 'aws', addr: '10.40.0.0', pfx: 16, az: 3, futureAz: false, preset: 'Three tier (web, app, data)',
    names: { public: ['edge-a'], database: ['orders-db', '', 'reporting-db'] },
    about: 'The three-tier plan with three subnets renamed by hand (1.6.0): edge-a, orders-db and reporting-db. Every other subnet keeps its automatic tier-zone name.' },
  { dir: 'aws-three-tier-no-nat', cloud: 'aws', addr: '10.50.0.0', pfx: 16, az: 3, futureAz: false, nat: 'none', preset: 'Three tier (web, app, data)',
    about: 'The three-tier plan with NAT set to None (1.7.0): an internet gateway for the public subnets, no NAT gateway and no Elastic IP, and one private route table without a default route. For networks that reach the outside through VPC endpoints, a proxy or a Transit Gateway.' },
];

const files = { aws: { 'main.tf': 'tfAws', 'template.yaml': 'cfnAws', 'routing.md': 'routingMd' }, azure: { 'azure.sh': 'azureCli' }, gcp: { 'gcloud.sh': 'gcloud' } };
const common = { 'subnets.csv': 'csv', 'subnets.json': 'json', 'subnets.md': 'md', 'diagram.drawio': 'drawio' };

for (const sc of SCENARIOS) {
  e.configure({ cloud: sc.cloud, addr: sc.addr, pfx: sc.pfx, az: sc.az, futureAz: !!sc.futureAz, contig: true, growth: sc.growth ?? 50, existing: '', routing: true, nat: sc.nat || 'zonal', preset: sc.preset });
  for (const [tier, x] of Object.entries(sc.names || {})) e.S.tiers.find(t => t.n === tier).x = x;
  const R = e.run();
  if (R.errors.length) throw new Error(sc.dir + ': ' + R.errors.join('; '));
  const dir = path.join(ROOT, 'examples', sc.dir);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, fn] of Object.entries({ ...(files[sc.cloud] || {}), ...common })) fs.writeFileSync(path.join(dir, name), e[fn](R) + '\n');
  const review = R.review.items.map(i => `- **${i.k.toUpperCase()}** ${i.t}`).join('\n');
  const hash = Buffer.from(JSON.stringify({ c: e.S.cloud, a: e.S.addr, p: e.S.pfx, z: e.S.az, f: e.S.futureAz ? 1 : 0, k: 1, g: e.S.growth, e: '', t: e.S.tiers.map(t => (t.x ? [t.n, t.r, t.m, t.v, t.x] : [t.n, t.r, t.m, t.v])), r: 1, n: e.S.nat === 'regional' ? 1 : e.S.nat === 'none' ? 2 : 0 })).toString('base64').replace(/=+$/, '');
  fs.writeFileSync(path.join(dir, 'README.md'), `# ${sc.dir}

${sc.about}

[![Open in VPC Subnet Planner](https://jhooq.com/tools/vpc-subnet-planner/badge.svg)](https://jhooq.com/tools/vpc-subnet-planner/#${hash})

Open this exact plan in the tool: https://jhooq.com/tools/vpc-subnet-planner/#${hash}

The same plan as an editable diagram: [diagram.drawio](diagram.drawio) (open it in [draw.io](https://app.diagrams.net/)).

## Plan

${e.md(R)}

Design review score: **${R.review.score}/100**

${review}
${sc.cloud === 'aws' ? `
## Routing

What the plan creates besides the subnets, in the order you create it by hand. The names are the Name tags of the Terraform export. The same table is in [routing.md](routing.md).

${e.routingMd(R)}
` : ''}
Files in this folder are generated by \`node scripts/generate-examples.js\` - do not edit them by hand.
`);
  console.log(`${sc.dir}: ${R.subnets.length} subnets, score ${R.review.score}, ${R.free.length} free blocks`);
}
