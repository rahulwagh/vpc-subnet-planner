# Changelog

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
