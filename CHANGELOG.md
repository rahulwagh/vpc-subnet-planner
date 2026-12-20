# Changelog

## 1.8.1 - 2026-12-20

1.8.0 put the route tables on the screen, but the draw.io file, the one that ends up in the design document, still showed subnets only.

- **The draw.io export names the route table on every subnet (AWS).** A fourth line on the subnet box (`route table private-rt-a`) and the full name in the tooltip. Subnet boxes in the file are 94 px high instead of 78 px on AWS with routing on. A subnet in a reserved future zone has no route table line.
- **One card per route table under the region.** Name, each route as destination → target (the local route, the default route if there is one, the S3 gateway endpoint route) and the subnets that use it. The cards are plain shapes: move them or delete them. Their number follows the NAT choice: five for one NAT gateway per zone, three for Regional or none.
- Azure, Google Cloud, Generic and plans with routing off export exactly as before. The traced request is not part of the file.
- The seven AWS examples have a new `diagram.drawio`. One new test, 34 in total.

## 1.8.0 - 2026-12-20

Route tables were in the Routing card and in the exports, but the steps never mentioned them and the diagram did not show which subnet uses which route table or how a request leaves the VPC.

- **Sub-step 4c "Route tables" (AWS).** One card per route table, laid out like the Routes tab of the console: name, Destination and Target rows (the local route, the default route if there is one, the S3 gateway endpoint route) and the subnets that use it. 4b has a link that jumps to it.
- **The diagram names the route table on every subnet.** Subnet boxes are 74 px high instead of 58 px on AWS with routing on; other clouds and routing off are unchanged.
- **A traced request.** Click a subnet in 4c: the diagram draws a dashed path with numbered hops (subnet, NAT gateway in its public subnet, internet gateway, internet) and the same hops are written under the cards with the name of every resource. A subnet whose route table has no default route shows where the request is dropped. The trace follows the NAT choice: zonal, Regional or none. It is drawn in step 4 and in the Expert view, not in the embed view.
- The hint under the tier cards ("Size by prefix or by hosts needed") has the size of the other hints.
- Engine: `routeTables(R)` and `tracePath(R, from)`, both built on `routingPlan(R)`. Three new tests, 33 in total.
- No change to the exports or the share links. The draw.io export does not show route tables yet.

## 1.7.1 - 2026-12-19

The "Internet access" line that 1.7.0 added under the tiers was easy to miss: one small label, three small buttons, and a sentence that explained the result but not the choice.

- **Step 4 has two sub-steps on AWS.** 4a "Tiers and sizes" holds the layouts and the tier cards, with a link that jumps to 4b. 4b "Internet access" is a panel of its own.
- **The NAT gateway choice is three cards.** The panel asks one question, how the private subnets should reach the internet, and each answer says what it means and what it costs per month: one NAT gateway per zone, one Regional NAT gateway, or no NAT gateway.
- Azure, Google Cloud and Generic are unchanged (no sub-step headings, no panel).
- No change to the engine, the exports or the share links; the 30 tests are the same.

## 1.7.0 - 2026-12-19

The diagram always drew an internet gateway and a NAT gateway on every public subnet, but the only place to change that was a small control in the Export tab, and the route tables behind it were visible only in the generated code.

- **Internet access, in the tiers step.** A line under the tier cards says what the roles add up to (internet gateway for public subnets, how private subnets go out, what it costs per month) and holds the NAT choice, which moved here from the Export tab: one per zone, Regional, or **None**. The diagram follows the choice as you click.
- **NAT: None.** No NAT gateway and no Elastic IP. Private subnets get one route table with no default route, the diagram marks them "no internet route", and the review says what that saves and what private instances then need (VPC endpoints, a proxy or a Transit Gateway route). Terraform and CloudFormation follow it; the share link stores it as `n:2`.
- **Routing table in the review.** A new card lists everything the plan creates besides the subnets, in the order you create it by hand: the internet gateway, the public route table with its route and subnets, each NAT gateway with its zone, public subnet and Elastic IP, each private route table, the isolated route table and the S3 gateway endpoint, each with its name. "Copy as Markdown" copies it. The AWS examples carry it as `routing.md`.
- **Names by zone letter.** NAT gateways and their private route tables are tagged `<name>-nat-a` and `<name>-private-rt-a` (they were `-nat-0` and `-private-rt-0`), matching the subnet names. The Elastic IPs (`<name>-nat-eip-a`) and the S3 endpoint (`<name>-s3-endpoint`) get a Name tag in Terraform; CloudFormation now tags the internet gateway, the NAT gateways, their Elastic IPs and the private route tables with the same names.
- **Nothing is replaced in a plan you already applied.** Terraform resource addresses and CloudFormation logical IDs are the same as in 1.6.1, so an existing deployment sees tag changes only. Terraform with one NAT per zone gains one local, `zones = ["a", "b", "c"]`.
- Share links without the new choice are byte-identical to 1.6.1 (`n` stays 0 for one per zone and 1 for Regional).
- Tests: 30 (three new: NAT None, names by zone letter with unchanged addresses, the routing plan). New example `aws-three-tier-no-nat`, validated in CI with the other AWS examples.

## 1.6.1 - 2026-12-19

- **Azure and Google Cloud: the table matches the exports.** A tier is one subnet on those clouds, and the `az` and `gcloud` exports always created it under the tier name (`public`). The subnet table, CSV, Markdown, JSON and draw.io said `public-1`. They now say `public` too. AWS and Generic are unchanged.

## 1.6.0 - 2026-12-19

- **The diagram shows each subnet's own name.** The blueprint and the zone cards printed the tier name in every zone, so three zones showed the same label three times. They now show `public-a`, `public-b`, `public-c`, the names the table and the exports already used. A zone column widens for long names.
- **Custom name per subnet.** Under every tier a line lists its subnet names; "Rename one" opens a box per zone (AWS and Generic). A name typed there replaces the automatic one in the diagram, the table, Terraform, CloudFormation, CSV, Markdown, JSON and draw.io. An empty box keeps the automatic name. Names are cleaned like the network name; on AWS the network name still goes in front of the tag.
- **Duplicate names are flagged.** Two subnets with one name (also two tiers with one name) are marked red and cost 25 points in the design review, because the Terraform map key or the CloudFormation logical ID would collide. CloudFormation logical IDs are made unique when two names differ only in punctuation.
- Custom names are kept in the permalink as a fifth element of the tier (`t`). A plan without custom names produces a byte-identical link and identical exports.
- Azure and Google Cloud are unchanged: a tier is one subnet there and the tier name is the subnet name.
- New example `aws-custom-subnet-names`, validated by CI with `terraform validate`; six new engine tests.

## 1.5.0 - 2026-12-18

- **Network name.** Step 2 has an optional name field under the network CIDR (VPC name on AWS and Google Cloud, VNet name on Azure). The name is shown on the blueprint, in the review summary and in the draw.io diagram.
- **Exports use it.** Terraform `variable "name"`, the CloudFormation `Name` parameter, `VNET=` and the Bicep `name` on Azure, `NET=` for gcloud (lowercased, hyphens only) and a `name` key in the JSON export. On AWS every subnet, gateway and route table is tagged with the name in front, as before.
- The name is kept in the permalink (`nm`). Spaces become hyphens, anything outside letters, digits, `.`, `_` and `-` is dropped, 63 characters at most.
- Left empty, nothing changes: exports keep `jhooq-vpc` and `jhooq-vnet`, and existing links are byte-identical.
- New engine test for the name in every export and in the permalink.

## 1.4.0 - 2026-12-16

- **Regional NAT gateway.** Under Export, next to the routing switch, NAT is a choice: one per zone (zonal, the default and what every older link means) or Regional (AWS, November 2025: one gateway active in every zone, no public subnet needed, up to 32 IPs per zone, no private NAT). The choice is in the permalink (`n`).
- **Cost per choice.** The design review's NAT line shows the monthly estimate for the choice made and says plainly that Regional is billed per active zone at the same rate, so the bill matches one zonal gateway per zone; Frankfurt's $0.052 is noted next to the US $0.045.
- **Exports follow it.** Terraform: `aws_nat_gateway` with `availability_mode = "regional"` and `vpc_id`, one private route table, provider `>= 6.0`. CloudFormation: `AWS::EC2::NatGateway` with `AvailabilityMode: regional`. The blueprint shows a Regional NAT pill beside the Internet Gateway instead of a NAT badge on every public subnet; the subnet table says "egress through the Regional NAT gateway".
- Toggling routing now re-renders the whole plan, so the review and the blueprint follow it.
- New example `aws-three-tier-regional-nat`, validated by CI with `terraform validate`; new engine test for the Regional export and the cost line.

## 1.3.2 - 2026-12-09

- Analytics: the cloud is now recorded with every click (it arrived empty, because the state object was never on `window`).
- Two new anonymous events: `planner_step` (the step a visitor reached, or "expert view") and `planner_plan` (the shape of the plan: range family and prefix, zone and tier counts, tier roles and sizes, existing-network count, growth, review score, error count), sent on review, export and when leaving. Never an address, a tier name or an existing network.
- Events raised before the analytics tag starts (page load, embed view) are queued and sent once it is configured.
- The intro says "Your addresses never leave your browser." instead of "Nothing leaves your browser."

## 1.3.1 - 2026-12-09

- The planner has a logo (`logo.svg`): one network feeding three subnets. It sits next to the heading, in the bar of the embed view, and is the browser-tab icon. No change to the planner.

## 1.3.0 - 2026-11-26

- **draw.io export.** New "draw.io" export tab, a "draw.io diagram" download on the review step and on the blueprint card, and "Open in draw.io" (opens app.diagrams.net with the diagram in the URL fragment). Region, VPC or VNet, zones and subnets are nested containers; existing networks are joined with `clear` / `OVERLAPS` connectors; the file links back to the plan. Opened and checked in app.diagrams.net for AWS, Azure and Google Cloud plans.
- **README badge.** "Copy README badge" gives Markdown that opens the exact plan; the badge image is `badge.svg` next to the tool.
- **Embed view.** `?embed=1` renders a read-only blueprint and subnet table for an `<iframe>`, with a link that opens the plan for editing; "Copy embed code" builds the snippet. Works when storage is blocked in third-party frames. The embed draws the blueprint at once, without the build animation.
- The copied snippet is also shown under the buttons, so it can be copied by hand where the clipboard API is blocked.
- Page title and description now say what people search for ("AWS VPC subnet calculator"); the tool name is unchanged.
- Hosted copy: the analytics tag loads only after a real interaction (carried over from the site copy).
- Tests: draw.io structure and escaping, badge and embed snippets round-trip to the plan. Examples gain `diagram.drawio` and a badge.

## 1.2.3 - 2026-10-19

- Design review (AWS): warning when the VPC overlaps 172.17.0.0/16 (used by AWS Cloud9 and SageMaker AI; Docker on EKS nodes).

## 1.2.2 - 2026-10-19

- Design review: an information item when an existing-network entry is a /8 or larger, explaining why the free alternatives jump to another private range and asking for the ranges actually in use.

## 1.2.0 - 2026-10-12

- Guided flow is the default: one question per step (cloud, address space, zones, tiers, existing networks, review) with a stepper, Back/Next, validation and a summary card with edit links. The zones step is skipped for Azure and Google Cloud. "Expert view" restores the everything-on-one-screen layout; the choice is remembered.
- Live blueprint under the step card: the region frame, then the VPC box (drawn with its CIDR and range), then the zone columns, then subnets appearing one by one (name first, CIDR and usable count a moment later) with NAT / no-internet-route / TGW badges, Internet and Internet Gateway, existing networks as boxes joined by clear/overlap lines, and the free blocks. New pieces animate in; "Replay" plays the whole build again.
- Share link now also carries the step and the view, so a shared plan opens at the review step and replays the build.
- Official AWS, Microsoft Azure and Google Cloud logos on the cloud cards and the blueprint frame (dark-mode aware), a generic rack icon for data centre.
- Fixes: tier name field was placed in the wrong grid column; teach-mode video capped to 420 px; future-zone subnets no longer collide with their badges.

## 1.1.0 - 2026-10-12

- Alignment padding is now visible: in contiguous mode the spare slots that round a tier up to a power-of-two block are drawn on the map (hatched, dimmed), listed in the subnet table as `padding (<tier> block)` and reported by the design review with a one-click fix (reserve a future zone).
- Terraform export passes `terraform fmt -check`: trailing CIDR comments in `locals.subnets` are column-aligned and single-line `variable` / `output` blocks no longer carry extra spaces.
- Repository: engine tests (`node --test test/`), generated examples for six scenarios, CI that runs the tests, `terraform validate` + `fmt -check` on the AWS exports and syntax checks on the CLI scripts.

## 1.0.0 - 2026-10-12

- First public release at https://jhooq.com/tools/vpc-subnet-planner/
- AWS, Azure, Google Cloud and generic IPv4 rules (reserved addresses, smallest subnet, VPC size limits, zonal vs regional subnets).
- Largest-first aligned packing, contiguous tier blocks, future-zone reservation, sizing by prefix or by hosts with growth headroom.
- Design review with score, overlap check against existing networks with free-block suggestions, NAT gateway cost estimate, EKS node capacity hint.
- Exports: Terraform (cidrsubnet-derived, routing with NAT per zone, isolated route table, S3 gateway endpoint), CloudFormation, Azure CLI / Bicep, gcloud, Markdown, CSV, JSON.
- Proportional / equal-width address map, zone layout cards, Teach-me mode with the companion videos, dark mode, print, shareable link that encodes the whole plan in the URL fragment.
