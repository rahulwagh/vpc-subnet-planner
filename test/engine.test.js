'use strict';
// Behavioural tests for the planner engine. Run: node --test test/engine.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const load = require('./extract-engine');

const HTML = path.join(__dirname, '..', 'index.html');
const base = { cloud: 'aws', addr: '10.0.0.0', pfx: 16, az: 3, futureAz: false, contig: true, growth: 50, existing: '', routing: true };
const fresh = (over = {}) => load(HTML).configure({ ...base, preset: 'Three tier (web, app, data)', ...over });
const sz = p => 2 ** (32 - p);
// values come out of a separate vm realm, so compare by value rather than by prototype
const same = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);

test('ip helpers round-trip and reject bad input', () => {
  const e = fresh();
  assert.equal(e.n2ip(e.ip2n('10.1.2.3')), '10.1.2.3');
  assert.equal(e.ip2n('10.1.2'), null);
  assert.equal(e.ip2n('10.1.2.256'), null);
  assert.equal(e.parseCidr('10.0.0.0/33'), null);
  same(e.parseCidr('10.0.5.0/16'), { base: e.ip2n('10.0.0.0'), prefix: 16, raw: e.ip2n('10.0.5.0') });
});

test('hostsToPrefix adds growth headroom and the reserved addresses', () => {
  const e = fresh();
  assert.equal(e.hostsToPrefix(50, 5, 0), 26);    // 50+5 = 55  -> /26 (64)
  assert.equal(e.hostsToPrefix(50, 5, 50), 25);   // 75+5 = 80  -> /25 (128)
  assert.equal(e.hostsToPrefix(251, 5, 0), 24);   // exactly a /24
  assert.equal(e.hostsToPrefix(252, 5, 0), 23);   // one more host tips it over
  assert.equal(e.hostsToPrefix(800, 5, 50), 21);  // 1200+5 -> /21 (2048)
});

test('every preset packs without overlap, on aligned boundaries, inside the network', () => {
  const e = fresh();
  for (const preset of Object.keys(e.PRESETS)) {
    e.configure({ ...base, preset });
    const R = e.run();
    assert.equal(R.errors.length, 0, preset + ' should fit in a /16');
    const subs = R.subnets;
    for (const s of subs) {
      assert.equal(s.base % sz(s.prefix), 0, `${preset}: ${s.cidr} is not aligned`);
      assert.ok(s.base >= R.vpc.base && s.base + sz(s.prefix) <= R.vpc.base + sz(R.vpc.prefix), `${preset}: ${s.cidr} outside the VPC`);
    }
    for (let i = 0; i < subs.length; i++) for (let j = i + 1; j < subs.length; j++)
      assert.equal(e.overlaps(subs[i], subs[j]), false, `${preset}: ${subs[i].cidr} overlaps ${subs[j].cidr}`);
    const used = subs.reduce((a, s) => a + s.total, 0);
    const free = R.free.reduce((a, f) => a + sz(f.prefix), 0);
    const pad = R.pad.reduce((a, f) => a + sz(f.prefix), 0);
    assert.equal(used + pad + free, sz(16), preset + ': subnets + alignment padding + free must equal the whole network');
    assert.equal(R.used + free, sz(16), preset + ': tier blocks + free must equal the whole network');
  }
});

test('three zones in contiguous mode leave one padding slot per tier, and a reserved 4th zone uses it', () => {
  let R = fresh().run();
  same(R.pad.map(p => `${p.tier.n} ${e2(p)}`), ['private 10.0.48.0/20', 'public 10.0.67.0/24', 'database 10.0.71.0/24']);
  assert.ok(R.review.items.some(i => i.k === 'warn' && /alignment padding/.test(i.t)));
  R = fresh({ futureAz: true }).run();
  assert.equal(R.pad.length, 0);
  R = fresh({ az: 4 }).run();
  assert.equal(R.pad.length, 0, 'four zones fill the power-of-two block exactly');
  R = fresh({ az: 5 }).run();
  assert.equal(R.pad.length, 9, 'five zones round up to eight slots: three padding slots per tier');
  function e2(p) { return fresh().cidrStr(p.base, p.prefix); }
});

test('non-contiguous mode packs every subnet largest-first with no padding at all', () => {
  const R = fresh({ contig: false }).run();
  assert.equal(R.pad.length, 0);
  assert.equal(R.blocks.length, 0);
  const used = R.subnets.reduce((a, s) => a + s.total, 0);
  const free = R.free.reduce((a, f) => a + sz(f.prefix), 0);
  assert.equal(used + free, sz(16));
  for (let i = 1; i < R.subnets.length; i++) assert.ok(R.subnets[i].base >= R.subnets[i - 1].base + R.subnets[i - 1].total, 'sorted and non-overlapping');
});

test('contiguous mode keeps each tier inside one summary block', () => {
  const e = fresh();
  const R = e.run();
  for (const b of R.blocks) {
    const mine = R.subnets.filter(s => s.tier.n === b.tier.n);
    for (const s of mine) assert.ok(s.base >= b.base && s.base + s.total <= b.base + sz(b.prefix), `${s.cidr} outside block ${e.cidrStr(b.base, b.prefix)}`);
  }
  // three /20 private subnets live in one /18 (3 zones round up to 4 slots)
  const priv = R.blocks.find(b => b.tier.n === 'private');
  assert.equal(priv.prefix, 18);
});

test('reserving a future zone adds a 4th slot but no 4th live subnet', () => {
  const e = fresh({ futureAz: true });
  const R = e.run();
  assert.equal(R.subnets.filter(s => !s.future).length, 9);
  assert.equal(R.subnets.filter(s => s.future).length, 3);
  assert.equal(R.subnets.find(s => s.future && s.tier.n === 'public').cidr, '10.0.67.0/24');
});

test('reserved addresses follow each cloud', () => {
  // cloud -> [reserved per subnet, smallest allowed prefix, usable hosts in that smallest subnet]
  const want = { aws: [5, 28, 11], azure: [5, 29, 3], gcp: [4, 29, 4], generic: [2, 30, 2] };
  for (const [cloud, [reserved, minPrefix, usable]] of Object.entries(want)) {
    const e = fresh({ cloud, az: 1 });
    assert.equal(e.CLOUDS[cloud].minPrefix, minPrefix, cloud + ' smallest subnet');
    e.S.tiers = [{ n: 't', r: 'private', m: 'prefix', v: minPrefix }];
    const s = e.run().subnets[0];
    assert.equal(s.reserved.length, reserved, cloud);
    assert.equal(s.usable, usable, `${cloud} usable in a /${minPrefix}`);
  }
  const aws = fresh().run().subnets.find(s => s.tier.n === 'public');
  assert.equal(aws.usable, 251, 'AWS /24 has 251 usable addresses');
  same(aws.reserved.slice(1, 4).map(r => r[1]), ['VPC router', 'Amazon DNS (Route 53 Resolver)', 'reserved for future use']);
});

test('a mistyped network address is snapped to its boundary and flagged', () => {
  const e = fresh({ addr: '10.0.5.0' });
  const R = e.run();
  assert.equal(e.cidrStr(R.vpc.base, R.vpc.prefix), '10.0.0.0/16');
  assert.ok(R.vpc.misaligned);
  assert.ok(R.review.items.some(i => i.k === 'warn' && /not on a \/16 boundary/.test(i.t)));
});

test('public ranges and illegal AWS sizes fail the review', () => {
  let R = fresh({ addr: '11.0.0.0' }).run();
  assert.ok(R.review.items.some(i => i.k === 'bad' && /Public address space/.test(i.t)));
  R = fresh({ addr: '10.0.0.0', pfx: 12 }).run();
  assert.ok(R.review.items.some(i => i.k === 'bad' && /\/16 to \/28/.test(i.t)));
  const e = fresh();
  e.S.tiers = [{ n: 'public', r: 'public', m: 'prefix', v: 28 }];
  R = e.run();
  assert.ok(R.review.items.some(i => i.k === 'bad' && /Application Load Balancer/.test(i.t)));
});

test('overlap with an existing network is detected and free alternatives are suggested', () => {
  const e = fresh({ existing: '10.0.0.0/8 corporate\n192.168.0.0/16 home lab' });
  const R = e.run();
  assert.equal(R.existing.filter(x => x.hit).length, 1);
  assert.ok(R.review.items.some(i => i.k === 'bad' && /Overlaps 1 existing network/.test(i.t)));
  same(R.suggest, ['172.16.0.0/16', '172.17.0.0/16', '172.18.0.0/16', '172.19.0.0/16']);
});

test('a plan that cannot fit reports which tier failed instead of silently truncating', () => {
  const e = fresh({ pfx: 22 });
  const R = e.run();
  // a /20 tier cannot be bigger than its /22 network, so it is clamped to /22 and its 4-slot block becomes a /20
  assert.ok(R.errors.some(m => /private: a \/20 block does not fit in 10.0.0.0\/22/.test(m)), R.errors.join(' | '));
  assert.ok(R.errors.some(m => /database: a \/22 block does not fit/.test(m)), R.errors.join(' | '));
  // the public /24 tier still fits, so it is placed; the two that do not fit are reported, not dropped silently
  same([...new Set(R.subnets.map(s => s.tier.n))], ['public']);
  assert.equal(R.errors.length, 2);
});

test('free space is reported as aligned CIDR blocks', () => {
  const e = fresh();
  same(e.splitFree(e.ip2n('10.0.72.0'), e.ip2n('10.1.0.0')).map(f => e.cidrStr(f.base, f.prefix)),
    ['10.0.72.0/21', '10.0.80.0/20', '10.0.96.0/19', '10.0.128.0/17']);
});

test('Terraform export derives every subnet with cidrsubnet() that reproduces the planned CIDR', () => {
  const e = fresh({ futureAz: true });
  const R = e.run();
  const tf = e.tfAws(R);
  const re = /"([\w-]+)"\s*= \{ cidr = cidrsubnet\(local\.vpc_cidr, (\d+), (\d+)\).*# (\S+)/g;
  let m, n = 0;
  while ((m = re.exec(tf))) {
    n++;
    const [, name, newbits, netnum, cidr] = m;
    const p = R.vpc.prefix + Number(newbits);
    const addr = R.vpc.base + Number(netnum) * sz(p);
    assert.equal(e.cidrStr(addr, p), cidr, name);
    assert.equal(R.subnets.find(s => s.name === name).cidr, cidr, name);
  }
  assert.equal(n, 9, 'future-zone subnets are listed as free space, not as resources');
  assert.match(tf, /resource "aws_nat_gateway" "this"/);
  assert.match(tf, /aws_vpc_endpoint" "s3"/);
});

test('Regional NAT: one gateway with availability_mode, one private route table, cost line unchanged', () => {
  const z = fresh({ futureAz: true }).run();
  const e = fresh({ futureAz: true, nat: 'regional' });
  const R = e.run();
  const tf = e.tfAws(R);
  assert.match(tf, /availability_mode = "regional"/);
  assert.doesNotMatch(tf, /subnet_id\s+= \[for k, s in local\.subnets/);
  assert.doesNotMatch(tf, /aws_eip/);
  assert.match(tf, /route_table_id = aws_route_table\.private\.id/);
  assert.match(tf, /version = ">= 6\.0"/);
  assert.match(e.cfnAws(R), /AvailabilityMode: regional, VpcId: !Ref VPC/);
  assert.doesNotMatch(e.cfnAws(R), /Nat0:/);
  const cost = t => t.review.items.find(i => /NAT gateway cost/.test(i.t)).t.match(/about \$(\d+)/)[1];
  assert.equal(cost(R), cost(z), 'Regional costs the same per active zone as one zonal gateway per zone');
  assert.match(R.review.items.find(i => /NAT gateway cost/.test(i.t)).t, /1 Regional gateway active in 3 zones/);
});

test('the other exporters cover every subnet', () => {
  const e = fresh();
  const R = e.run();
  assert.equal(JSON.parse(e.json(R)).subnets.length, 9);
  assert.equal(e.csv(R).trim().split('\n').length, 10);
  assert.equal((e.cfnAws(R).match(/Type: AWS::EC2::Subnet$/gm) || []).length, 9);
  e.configure({ ...base, cloud: 'azure', preset: 'Three tier (web, app, data)' });
  assert.equal((e.azureCli(e.run()).match(/az network vnet subnet create/g) || []).length, 3, 'Azure subnets are not zonal');
  e.configure({ ...base, cloud: 'gcp', preset: 'Three tier (web, app, data)' });
  assert.equal((e.gcloud(e.run()).match(/gcloud compute networks subnets create/g) || []).length, 3);
});

test('draw.io export is balanced XML with one cell per subnet inside its zone container', () => {
  const e = fresh({ futureAz: true, existing: '10.1.0.0/16 on-prem\n10.0.0.0/8 corporate' });
  const R = e.run();
  const x = e.drawio(R);
  assert.match(x, /^<mxfile /);
  assert.match(x, /<\/mxfile>$/);
  // every opened element is closed (self-closing ones excluded)
  const open = (x.match(/<(?!\/)[A-Za-z][^>]*[^\/]>/g) || []).length;
  const close = (x.match(/<\/[A-Za-z]+>/g) || []).length;
  assert.equal(open, close, 'open and close tags balance');
  const ids = [...x.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'cell ids are unique');
  assert.equal(ids.filter(i => i.startsWith('sn-')).length, 12, '3 tiers x (3 zones + 1 reserved)');
  assert.equal(ids.filter(i => i.startsWith('zone-')).length, 4);
  for (const s of R.subnets) assert.ok(x.includes(s.cidr), s.cidr + ' is in the diagram');
  // subnets sit in their zone, zones in the VPC, the VPC in the region
  assert.match(x, /id="sn-0-2"><mxCell [^>]*parent="zone-2"/);
  assert.match(x, /id="zone-2"[^>]*parent="vpc"/);
  assert.match(x, /id="vpc"[^>]*parent="region"/);
  assert.match(x, /value="OVERLAPS"[^>]*source="vpc" target="ext-1"/);
  assert.match(x, /value="clear"[^>]*source="vpc" target="ext-0"/);
  assert.ok(x.includes(' link="https://jhooq.com/tools/vpc-subnet-planner/#'), 'the file links back to the plan');
  assert.ok(!/[<>]/.test(x.replace(/<[^<>]*>/g, '')), 'no stray angle brackets outside tags');
});

test('draw.io export for Azure and Google Cloud has one lane and no AWS shapes', () => {
  for (const cloud of ['azure', 'gcp']) {
    const e = fresh({ cloud });
    const x = e.drawio(e.run());
    assert.equal((x.match(/ id="zone-/g) || []).length, 1, cloud);
    assert.equal((x.match(/ id="sn-/g) || []).length, 3, cloud);
    assert.ok(!x.includes('mxgraph.aws4'), cloud);
  }
});

test('tier names with markup characters are escaped in the draw.io export', () => {
  const e = fresh();
  e.S.tiers[0].n = 'web<&">';
  const x = e.drawio(e.run());
  assert.ok(x.includes('web&amp;lt;&amp;amp;&quot;&amp;gt;-a'), 'label is HTML-escaped, then attribute-escaped');
  assert.ok(!x.includes('web<'), 'no raw markup');
});

test('badge and embed snippets carry the plan in the fragment and decode back to it', () => {
  const e = fresh({ addr: '10.42.0.0', az: 2 });
  const R = e.run();
  const badge = e.badgeMarkdown();
  const m = badge.match(/^\[!\[Open in VPC Subnet Planner\]\(https:\/\/jhooq\.com\/tools\/vpc-subnet-planner\/badge\.svg\)\]\(https:\/\/jhooq\.com\/tools\/vpc-subnet-planner\/#([A-Za-z0-9+\/]+)\)$/);
  assert.ok(m, badge);
  const state = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  assert.equal(state.a, '10.42.0.0'); assert.equal(state.z, 2); assert.equal(state.s, 6, 'a shared plan opens on the review step');
  const embed = e.embedCode(R);
  assert.match(embed, /^<iframe src="https:\/\/jhooq\.com\/tools\/vpc-subnet-planner\/\?embed=1#/);
  assert.ok(embed.includes('#' + m[1] + '"'), 'same plan as the badge');
  assert.match(embed, /<a href="[^"]+">Open this plan in the VPC Subnet Planner on jhooq\.com<\/a>/);
});

test('a network name is cleaned, used in every export and the permalink, and absent when empty', () => {
  const e = fresh();
  const R0 = e.run();
  assert.match(e.tfAws(R0), /variable "name" \{ default = "jhooq-vpc" \}/, 'no name keeps the old default');
  assert.equal(JSON.parse(e.json(R0)).name, undefined);
  assert.equal(JSON.parse(Buffer.from(e.encState(), 'base64').toString('utf8')).nm, undefined, 'older links stay byte-identical');
  e.S.name = ' Jhooq Prod/VPC <x> ';
  const R = e.run();
  assert.match(e.tfAws(R), /variable "name" \{ default = "Jhooq-ProdVPC-x" \}/, 'spaces become hyphens, markup is dropped');
  e.S.name = 'jhooq-prod-vpc';
  assert.match(e.tfAws(R), /variable "name" \{ default = "jhooq-prod-vpc" \}/);
  assert.match(e.cfnAws(R), /Default: jhooq-prod-vpc/);
  assert.equal(JSON.parse(e.json(R)).name, 'jhooq-prod-vpc');
  assert.ok(e.drawio(R).includes('VPC jhooq-prod-vpc'), 'the diagram labels the VPC with its name');
  assert.equal(JSON.parse(Buffer.from(e.encState(), 'base64').toString('utf8')).nm, 'jhooq-prod-vpc');
  e.configure({ cloud: 'azure' });
  assert.match(e.azureCli(e.run()), /VNET=jhooq-prod-vpc/);
  e.S.name = 'Jhooq_Prod.VPC';
  e.configure({ cloud: 'gcp' });
  assert.match(e.gcloud(e.run()), /NET=jhooq-prod-vpc/, 'Google Cloud network names are lowercase with hyphens');
});

// ---- 1.6.0: subnet names ----
const tierNames = (R, i) => R.subnets.filter(s => s.tier.i === i).sort((a, b) => a.z - b.z).map(s => s.name);
test('subnets are named tier-zone, and a custom name replaces one subnet only', () => {
  const e = fresh();
  same(tierNames(e.run(), 0), ['public-a', 'public-b', 'public-c']);
  e.S.tiers[0].x = ['edge', '', null];
  const R = e.run();
  same(tierNames(R, 0), ['edge', 'public-b', 'public-c']);
  same(R.dups, []);
  e.S.tiers[0].x = ['  my "edge" subnet  '];
  assert.equal(tierNames(e.run(), 0)[0], 'my-edge-subnet', 'cleaned like the network name');
});
test('a custom subnet name reaches every export', () => {
  const e = fresh();
  e.S.tiers[2].x = [undefined, 'orders-db'];
  const R = e.run();
  assert.match(e.tfAws(R), /"orders-db"\s+= \{ cidr = cidrsubnet\(local\.vpc_cidr, 8, 69\), az = 1, tier = "database"/);
  assert.match(e.cfnAws(R), /\n  OrdersDbSubnet:\n/);
  assert.match(e.cfnAws(R), /\$\{Name\}-orders-db"/);
  assert.match(e.csv(R), /\norders-db,database,data,b,10\.0\.69\.0\/24,/);
  assert.match(e.md(R), /\| orders-db \| database/);
  assert.ok(JSON.parse(e.json(R)).subnets.some(s => s.name === 'orders-db' && s.cidr === '10.0.69.0/24'));
  assert.match(e.drawio(R), /orders-db/);
});
test('duplicate subnet names are flagged in the review, also when two tiers share a name', () => {
  const e = fresh();
  const before = e.run().review.score;
  e.S.tiers[0].x = ['private-b'];
  const R = e.run();
  same(R.dups, ['private-b']);
  assert.equal(R.review.score, before - 25);
  assert.ok(R.review.items.some(i => i.k === 'bad' && /both named private-b/.test(i.t)));
  delete e.S.tiers[0].x;
  e.S.tiers[1].n = 'public';
  same(e.run().dups, ['public-a', 'public-b', 'public-c']);
});
test('CloudFormation logical IDs stay unique when names differ only in punctuation', () => {
  const e = fresh();
  e.S.tiers[0].x = ['app-1', 'app.1'];
  const ids = e.cfnAws(e.run()).split('\n').filter(l => /^  [A-Za-z0-9]+Subnet:$/.test(l));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('  App1Subnet:') && ids.includes('  App12Subnet:'));
});
test('the permalink keeps custom names, and a plan without them is byte-identical to 1.5.0', () => {
  const e = fresh();
  const plain = e.encState();
  e.S.tiers[0].x = ['edge', '', ''];
  const s = JSON.parse(Buffer.from(e.encState(), 'base64').toString('utf8'));
  same(s.t[0], ['public', 'public', 'prefix', 24, ['edge']]);
  assert.equal(s.t[1].length, 4);
  delete e.S.tiers[0].x;
  assert.equal(e.encState(), plain);
});
test('Azure and Google Cloud name a subnet exactly like its tier, in the table and in the exports, and ignore custom names', () => {
  for (const cloud of ['azure', 'gcp']) {
    const e = fresh({ cloud });
    e.S.tiers[0].x = ['edge'];
    const R = e.run();
    same(R.subnets.map(s => s.name).sort(), ['database', 'private', 'public']);
    assert.match(e.csv(R), /\npublic,public,public,/);
    assert.match(e.md(R), /\| public \| public \(Public\)/);
    assert.ok(JSON.parse(e.json(R)).subnets.every(s => s.name === s.tier));
    assert.match(cloud === 'azure' ? e.azureCli(R) : e.gcloud(R), cloud === 'azure' ? /--name public --address-prefixes/ : /subnets create public --project/);
    e.S.tiers[1].n = 'public';
    same(e.run().dups, ['public'], 'two tiers with one name are still flagged');
  }
});
