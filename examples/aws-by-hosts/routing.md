| # | Create | Name | Details |
|---|---|---|---|
| 1 | Internet gateway | `jhooq-vpc-igw` | Attach it to the VPC jhooq-vpc. |
| 2 | Public route table | `jhooq-vpc-public-rt` | Route 0.0.0.0/0 → jhooq-vpc-igw. Subnets: web-a, web-b. |
| 3 | NAT gateway, zone a | `jhooq-vpc-nat-a` | In the public subnet web-a, with the Elastic IP jhooq-vpc-nat-eip-a. |
| 4 | NAT gateway, zone b | `jhooq-vpc-nat-b` | In the public subnet web-b, with the Elastic IP jhooq-vpc-nat-eip-b. |
| 5 | Private route table, zone a | `jhooq-vpc-private-rt-a` | Route 0.0.0.0/0 → jhooq-vpc-nat-a. Subnets: app-a. |
| 6 | Private route table, zone b | `jhooq-vpc-private-rt-b` | Route 0.0.0.0/0 → jhooq-vpc-nat-b. Subnets: app-b. |
| 7 | Isolated route table | `jhooq-vpc-isolated-rt` | No default route. Subnets: db-a, db-b. For database, isolated and transit tiers. |
| 8 | S3 gateway endpoint | `jhooq-vpc-s3-endpoint` | Free. Attach it to 3 route tables: jhooq-vpc-isolated-rt, jhooq-vpc-private-rt-a, jhooq-vpc-private-rt-b. |
