| # | Create | Name | Details |
|---|---|---|---|
| 1 | Internet gateway | `jhooq-vpc-igw` | Attach it to the VPC jhooq-vpc. |
| 2 | Public route table | `jhooq-vpc-public-rt` | Route 0.0.0.0/0 → jhooq-vpc-igw. Subnets: public-a, public-b, public-c. |
| 3 | NAT gateway, zone a | `jhooq-vpc-nat-a` | In the public subnet public-a, with the Elastic IP jhooq-vpc-nat-eip-a. |
| 4 | NAT gateway, zone b | `jhooq-vpc-nat-b` | In the public subnet public-b, with the Elastic IP jhooq-vpc-nat-eip-b. |
| 5 | NAT gateway, zone c | `jhooq-vpc-nat-c` | In the public subnet public-c, with the Elastic IP jhooq-vpc-nat-eip-c. |
| 6 | Private route table, zone a | `jhooq-vpc-private-rt-a` | Route 0.0.0.0/0 → jhooq-vpc-nat-a. Subnets: nodes-pods-a. |
| 7 | Private route table, zone b | `jhooq-vpc-private-rt-b` | Route 0.0.0.0/0 → jhooq-vpc-nat-b. Subnets: nodes-pods-b. |
| 8 | Private route table, zone c | `jhooq-vpc-private-rt-c` | Route 0.0.0.0/0 → jhooq-vpc-nat-c. Subnets: nodes-pods-c. |
| 9 | Isolated route table | `jhooq-vpc-isolated-rt` | No default route. Subnets: database-a, database-b, database-c. For database, isolated and transit tiers. |
| 10 | S3 gateway endpoint | `jhooq-vpc-s3-endpoint` | Free. Attach it to 4 route tables: jhooq-vpc-isolated-rt, jhooq-vpc-private-rt-a, jhooq-vpc-private-rt-b, jhooq-vpc-private-rt-c. |
