| # | Create | Name | Details |
|---|---|---|---|
| 1 | Internet gateway | `jhooq-vpc-igw` | Attach it to the VPC jhooq-vpc. |
| 2 | Public route table | `jhooq-vpc-public-rt` | Route 0.0.0.0/0 → jhooq-vpc-igw. Subnets: public-a, public-b, public-c. |
| 3 | Private route table | `jhooq-vpc-private-rt` | No default route. Subnets: private-a, private-b, private-c. No NAT gateway in this plan. |
| 4 | Isolated route table | `jhooq-vpc-isolated-rt` | No default route. Subnets: database-a, database-b, database-c. For database, isolated and transit tiers. |
| 5 | S3 gateway endpoint | `jhooq-vpc-s3-endpoint` | Free. Attach it to 2 route tables: jhooq-vpc-isolated-rt, jhooq-vpc-private-rt. |
