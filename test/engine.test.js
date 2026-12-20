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

test('NAT none: no NAT gateway or Elastic IP, one private route table without a default route, and the link keeps the choice', () => {
  const e = fresh({ nat: 'none' });
  const R = e.run();
  const tf = e.tfAws(R);
  assert.doesNotMatch(tf, /aws_nat_gateway|aws_eip|nat_gateway_id/);
  assert.match(tf, /resource "aws_route_table" "private" \{\n  vpc_id = aws_vpc\.this\.id\n  tags   = \{ Name = "\$\{var\.name\}-private-rt" \}\n\}/);
  assert.match(tf, /route_table_ids   = concat\(\[aws_route_table\.isolated\.id\], \[aws_route_table\.private\.id\]\)/);
  assert.match(tf, /version = ">= 5\.0"/);
  const cfn = e.cfnAws(R);
  assert.doesNotMatch(cfn, /NatGateway|AWS::EC2::EIP|NatGatewayId/);
  assert.match(cfn, /PrivateRouteTable:\n    Type: AWS::EC2::RouteTable/);
  assert.equal((cfn.match(/RouteTableId: !Ref PrivateRouteTable \}/g) || []).length, 3, 'three private subnets are associated');
  assert.ok(R.review.items.some(i => i.k === 'info' && /No NAT gateway/.test(i.t)));
  assert.ok(!R.review.items.some(i => /NAT gateway cost/.test(i.t)));
  const dec = h => JSON.parse(Buffer.from(h, 'base64').toString());
  assert.equal(dec(e.encState()).n, 2);
  assert.equal(dec(fresh().encState()).n, 0, 'one per zone stays 0');
  assert.equal(dec(fresh({ nat: 'regional' }).encState()).n, 1, 'Regional stays 1');
  assert.match(e.drawio(R), /no NAT gateway, no internet route/);
});

test('NAT gateways, their Elastic IPs and route tables are named by zone letter, and resource addresses do not change', () => {
  const e = fresh();
  const R = e.run();
  const tf = e.tfAws(R);
  assert.match(tf, /  azs      = slice\(data\.aws_availability_zones\.available\.names, 0, 3\)\n  zones    = \["a", "b", "c"\] #/);
  assert.match(tf, /Name = "\$\{var\.name\}-nat-eip-\$\{local\.zones\[tonumber\(each\.key\)\]\}"/);
  assert.match(tf, /Name = "\$\{var\.name\}-nat-\$\{local\.zones\[tonumber\(each\.key\)\]\}"/);
  assert.match(tf, /Name = "\$\{var\.name\}-private-rt-\$\{local\.zones\[tonumber\(each\.key\)\]\}"/);
  assert.match(tf, /Name = "\$\{var\.name\}-s3-endpoint"/);
  // the addresses of 1.6.1 are kept, so an applied plan only sees tag changes
  assert.match(tf, /resource "aws_eip" "nat" \{\n  for_each = toset\(\[for k, s in local\.subnets : tostring\(s\.az\) if s\.role == "public"\]\)/);
  assert.match(tf, /resource "aws_nat_gateway" "this" \{\n  for_each      = aws_eip\.nat/);
  assert.match(tf, /resource "aws_route_table" "private" \{\n  for_each = aws_nat_gateway\.this/);
  const cfn = e.cfnAws(R);
  for (const [z, l] of [[0, 'a'], [1, 'b'], [2, 'c']]) {
    assert.ok(cfn.includes(`  NatEip${z}:\n    Type: AWS::EC2::EIP\n    Properties: { Domain: vpc, Tags: [{ Key: Name, Value: !Sub "\${Name}-nat-eip-${l}" }] }`));
    assert.ok(cfn.includes(`  Nat${z}:\n    Type: AWS::EC2::NatGateway`));
    assert.ok(cfn.includes(`Tags: [{ Key: Name, Value: !Sub "\${Name}-nat-${l}" }] }`));
    assert.ok(cfn.includes(`  PrivateRouteTable${z}:\n    Type: AWS::EC2::RouteTable\n    Properties: { VpcId: !Ref VPC, Tags: [{ Key: Name, Value: !Sub "\${Name}-private-rt-${l}" }] }`));
  }
  assert.match(cfn, /InternetGateway:\n    Type: AWS::EC2::InternetGateway\n    Properties: \{ Tags: \[\{ Key: Name, Value: !Sub "\$\{Name\}-igw" \}\] \}/);
  // Regional and none do not need the zone letters
  assert.doesNotMatch(fresh({ nat: 'regional' }).tfAws(fresh({ nat: 'regional' }).run()), /zones    = \[/);
  const off = fresh({ routing: false });
  assert.doesNotMatch(off.tfAws(off.run()), /zones    = \[/);
});

test('the routing plan lists the gateways and route tables in creation order with the names the exports use', () => {
  const e = fresh({ name: 'jhooq-prod-vpc' });
  const R = e.run();
  const rows = e.routingPlan(R);
  same(rows.map(r => r.name), ['jhooq-prod-vpc-igw', 'jhooq-prod-vpc-public-rt', 'jhooq-prod-vpc-nat-a', 'jhooq-prod-vpc-nat-b', 'jhooq-prod-vpc-nat-c',
    'jhooq-prod-vpc-private-rt-a', 'jhooq-prod-vpc-private-rt-b', 'jhooq-prod-vpc-private-rt-c', 'jhooq-prod-vpc-isolated-rt', 'jhooq-prod-vpc-s3-endpoint']);
  const by = n => rows.find(r => r.name === n);
  same(by('jhooq-prod-vpc-public-rt').subnets, ['public-a', 'public-b', 'public-c']);
  assert.equal(by('jhooq-prod-vpc-public-rt').route, '0.0.0.0/0 → jhooq-prod-vpc-igw');
  assert.equal(by('jhooq-prod-vpc-nat-b').subnet, 'public-b');
  assert.equal(by('jhooq-prod-vpc-nat-b').eip, 'jhooq-prod-vpc-nat-eip-b');
  same(by('jhooq-prod-vpc-private-rt-c').subnets, ['private-c']);
  assert.equal(by('jhooq-prod-vpc-private-rt-c').route, '0.0.0.0/0 → jhooq-prod-vpc-nat-c');
  same(by('jhooq-prod-vpc-isolated-rt').subnets, ['database-a', 'database-b', 'database-c']);
  assert.equal(by('jhooq-prod-vpc-isolated-rt').route, '');
  assert.equal(by('jhooq-prod-vpc-s3-endpoint').tables.length, 4);
  assert.equal(e.routingMd(R).split('\n').length, 12, 'header, separator and ten rows');

  const reg = fresh({ nat: 'regional' });
  same(reg.routingPlan(reg.run()).map(r => r.name), ['jhooq-vpc-igw', 'jhooq-vpc-public-rt', 'jhooq-vpc-nat-regional', 'jhooq-vpc-private-rt', 'jhooq-vpc-isolated-rt', 'jhooq-vpc-s3-endpoint']);
  const none = fresh({ nat: 'none' });
  same(none.routingPlan(none.run()).map(r => r.name), ['jhooq-vpc-igw', 'jhooq-vpc-public-rt', 'jhooq-vpc-private-rt', 'jhooq-vpc-isolated-rt', 'jhooq-vpc-s3-endpoint']);

  // a custom subnet name and a future zone: the table follows the subnets that exist
  const c = fresh({ futureAz: true });
  c.S.tiers.find(t => t.n === 'public').x = ['edge-a'];
  const cr = c.routingPlan(c.run());
  same(cr.find(r => r.name === 'jhooq-vpc-public-rt').subnets, ['edge-a', 'public-b', 'public-c']);
  assert.equal(cr.find(r => r.name === 'jhooq-vpc-nat-a').subnet, 'edge-a');
  assert.equal(cr.filter(r => r.k === 'nat').length, 3, 'no NAT gateway for the reserved zone');

  // nothing to list without routing, without a public tier only the isolated table and the endpoint, and never off AWS
  const off = fresh({ routing: false });
  assert.equal(off.routingPlan(off.run()).length, 0);
  const priv = fresh();
  priv.S.tiers = priv.S.tiers.filter(t => t.r !== 'public');
  same(priv.routingPlan(priv.run()).map(r => r.name), ['jhooq-vpc-isolated-rt', 'jhooq-vpc-s3-endpoint']);
  for (const cloud of ['azure', 'gcp', 'generic']) { const x = fresh({ cloud }); assert.equal(x.routingPlan(x.run()).length, 0); }
});

test('route tables list the local route, the default route and the S3 endpoint route, like the Routes tab of the console', () => {
  const e = fresh({ name: 'jhooq-prod-vpc' });
  const T = e.routeTables(e.run());
  same(T.map(t => t.short), ['public-rt', 'private-rt-a', 'private-rt-b', 'private-rt-c', 'isolated-rt']);
  same(T.map(t => t.kind), ['public', 'private', 'private', 'private', 'isolated']);
  const by = n => T.find(t => t.name === 'jhooq-prod-vpc-' + n);
  same(by('public-rt').routes, [{ dest: '10.0.0.0/16', target: 'local' }, { dest: '0.0.0.0/0', target: 'jhooq-prod-vpc-igw' }]);
  same(by('private-rt-b').routes, [{ dest: '10.0.0.0/16', target: 'local' }, { dest: '0.0.0.0/0', target: 'jhooq-prod-vpc-nat-b' }, { dest: 'S3 prefix list', target: 'jhooq-prod-vpc-s3-endpoint' }]);
  same(by('isolated-rt').routes, [{ dest: '10.0.0.0/16', target: 'local' }, { dest: 'S3 prefix list', target: 'jhooq-prod-vpc-s3-endpoint' }]);
  same(by('private-rt-b').subnets, ['private-b']);
  // every subnet that exists is in exactly one route table
  const R = e.run(); const live = R.subnets.filter(s => !s.future).map(s => s.name).sort();
  same(T.flatMap(t => t.subnets).sort(), live);

  const reg = fresh({ nat: 'regional' });
  same(reg.routeTables(reg.run()).map(t => t.short), ['public-rt', 'private-rt', 'isolated-rt']);
  const none = fresh({ nat: 'none' });
  same(none.routeTables(none.run()).find(t => t.short === 'private-rt').routes, [{ dest: '10.0.0.0/16', target: 'local' }, { dest: 'S3 prefix list', target: 'jhooq-vpc-s3-endpoint' }]);
  const off = fresh({ routing: false });
  assert.equal(off.routeTables(off.run()).length, 0);
  for (const cloud of ['azure', 'gcp', 'generic']) { const x = fresh({ cloud }); assert.equal(x.routeTables(x.run()).length, 0); }
});

test('a traced request goes subnet, route table, NAT gateway, public route table, internet gateway', () => {
  const e = fresh();
  const R = e.run();
  const t = e.tracePath(R, 'private-b');
  assert.equal(t.src, 'private-b');
  assert.equal(t.table, 'jhooq-vpc-private-rt-b');
  assert.equal(t.via, 'zonal');
  assert.equal(t.natHost, 'public-b');
  assert.equal(t.end, 'internet');
  assert.equal(t.steps.length, 4);
  assert.match(t.steps[0], /`private-b` uses the route table `jhooq-vpc-private-rt-b`.*`0\.0\.0\.0\/0`.*`jhooq-vpc-nat-b`/);
  assert.match(t.steps[1], /`jhooq-vpc-nat-b` sits in the public subnet `public-b`.*`jhooq-vpc-nat-eip-b`/);
  assert.match(t.steps[2], /`public-b` uses the route table `jhooq-vpc-public-rt`.*`jhooq-vpc-igw`/);
  assert.match(t.steps[3], /internet gateway `jhooq-vpc-igw`/);
  // without a source, or with a name that no longer exists, the first private subnet is traced; '-' switches the trace off
  assert.equal(e.tracePath(R, '').src, 'private-a');
  assert.equal(e.tracePath(R, 'gone').src, 'private-a');
  assert.equal(e.tracePath(R, '-'), null);

  const pub = e.tracePath(R, 'public-c');
  assert.equal(pub.via, 'igw');
  assert.equal(pub.steps.length, 2);
  assert.equal(pub.end, 'internet');
});

test('a traced request stops where the route table has no default route, and follows the NAT choice', () => {
  const e = fresh();
  const db = e.tracePath(e.run(), 'database-a');
  assert.equal(db.end, 'stop');
  assert.equal(db.table, 'jhooq-vpc-isolated-rt');
  assert.equal(db.steps.length, 1);
  assert.match(db.steps[0], /no route for `0\.0\.0\.0\/0`.*dropped/);
  assert.equal(db.notes.length, 1, 'the S3 gateway endpoint is the exception');

  const reg = fresh({ nat: 'regional' });
  const r = reg.tracePath(reg.run(), 'private-c');
  assert.equal(r.via, 'regional');
  assert.equal(r.table, 'jhooq-vpc-private-rt');
  assert.equal(r.natHost, undefined);
  assert.equal(r.steps.length, 3);
  assert.match(r.steps[1], /Regional NAT gateway `jhooq-vpc-nat-regional` needs no public subnet/);

  const none = fresh({ nat: 'none' });
  const n = none.tracePath(none.run(), 'private-a');
  assert.equal(n.end, 'stop');
  assert.equal(n.table, 'jhooq-vpc-private-rt');

  // a custom subnet name is the name in the trace, and the NAT gateway's host follows it
  const c = fresh();
  c.S.tiers.find(x => x.n === 'public').x = ['edge-a'];
  c.S.tiers.find(x => x.n === 'private').x = ['', 'app-b'];
  const ct = c.tracePath(c.run(), 'app-b');
  assert.equal(ct.src, 'app-b');
  assert.equal(ct.natHost, 'public-b');
  assert.equal(c.tracePath(c.run(), 'private-a').natHost, 'edge-a');

  // nothing to trace without routing or off AWS
  const off = fresh({ routing: false });
  assert.equal(off.tracePath(off.run(), ''), null);
  const az = fresh({ cloud: 'azure' });
  assert.equal(az.tracePath(az.run(), ''), null);
});

test('draw.io export names the route table on every AWS subnet and lists each route table with its routes', () => {
  const e = fresh({ name: 'jhooq-prod-vpc', futureAz: true });
  const R = e.run();
  const x = e.drawio(R);
  const ids = [...x.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'cell ids are unique');
  same(ids.filter(i => /^rt-\d/.test(i)), ['rt-0', 'rt-1', 'rt-2', 'rt-3', 'rt-4']);
  const cell = id => x.split('\n').find(l => l.includes(` id="${id}"`));
  // a live subnet names its route table in the label and in the tooltip; a reserved one has none
  assert.match(cell('sn-1-1'), /route table .*private-rt-b/);
  assert.match(cell('sn-1-1'), /Route table: jhooq-prod-vpc-private-rt-b/);
  assert.match(cell('sn-2-0'), /route table .*isolated-rt/);
  assert.ok(!cell('sn-0-3').includes('route table'), 'the reserved zone has no route table');
  // a card carries the name, every route and the subnets
  assert.match(cell('rt-0'), /jhooq-prod-vpc-public-rt.*10\.0\.0\.0\/16 → local.*0\.0\.0\.0\/0 → jhooq-prod-vpc-igw.*Subnets: public-a, public-b, public-c/);
  assert.match(cell('rt-2'), /0\.0\.0\.0\/0 → jhooq-prod-vpc-nat-b.*S3 prefix list → jhooq-prod-vpc-s3-endpoint.*Subnets: private-b/);
  assert.ok(!cell('rt-4').includes('0.0.0.0/0'), 'the isolated route table has no default route');
  const open = (x.match(/<(?!\/)[A-Za-z][^>]*[^\/]>/g) || []).length;
  const close = (x.match(/<\/[A-Za-z]+>/g) || []).length;
  assert.equal(open, close, 'open and close tags balance');

  // the NAT choice decides the cards; routing off, Azure and Google Cloud have none and keep the 78 px boxes
  const reg = fresh({ nat: 'regional' });
  assert.equal((reg.drawio(reg.run()).match(/ id="rt-\d/g) || []).length, 3);
  for (const over of [{ routing: false }, { cloud: 'azure' }, { cloud: 'gcp' }, { cloud: 'generic' }]) {
    const o = fresh(over); const ox = o.drawio(o.run());
    assert.ok(!/ id="rt-/.test(ox), JSON.stringify(over));
    assert.ok(!ox.includes('route table '), JSON.stringify(over));
    assert.ok(ox.includes('height="78"'), JSON.stringify(over));
  }
});
