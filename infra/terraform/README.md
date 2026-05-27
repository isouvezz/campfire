# Terraform — 원격 state (OCI Object Storage)

## 원격 state backend

state는 **OCI Object Storage `campfire-tfstate` 버킷**(S3 호환, versioning ON)에 저장된다(`provider.tf` `backend "s3"`). 로컬 단일본 유실/충돌 리스크 해소 + 이력 복구.

- state 버킷: `state-backend.tf`(`oci_objectstorage_bucket.tfstate`). ⚠️ **terraform으로 이 버킷을 destroy하지 말 것**(자기 state를 담음).
- 잠금: OCI S3 호환이 lock PutObject의 chunked encoding을 막아 `use_lockfile=false`. **동시 실행 금지(수동 규율)** — 두 명이 동시에 apply하지 말 것.

## ⚠️ terraform 실행 시 필수 환경변수

backend가 S3 호환이라 **모든 `terraform init/plan/apply`에 아래 env 필요**. 없으면 인증 실패 또는 `AWS chunked encoding not supported`(501) 에러.

```bash
cd infra/terraform
# S3 호환 자격증명(tfvars의 OCI S3 키와 동일)
export AWS_ACCESS_KEY_ID="$(grep '^oci_access_key' terraform.tfvars | sed 's/^[^\"]*\"\(.*\)\"$/\1/')"
export AWS_SECRET_ACCESS_KEY="$(grep '^oci_secret_key' terraform.tfvars | sed 's/^[^\"]*\"\(.*\)\"$/\1/')"
# OCI는 AWS SDK 기본 체크섬(aws-chunked)을 거부 → 비활성 필수
export AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED
export AWS_RESPONSE_CHECKSUM_VALIDATION=WHEN_REQUIRED

terraform plan   # 등
```

편의를 위해 위 4줄을 한 번 export 후 같은 셸에서 작업하면 된다. (creds·checksum env는 셸 종료 시 사라짐 — 커밋 금지.)

## 비상 복구

원격 state 손상/접근불가 시: `campfire-tfstate` 버킷 versioning에서 이전 버전 복원. 또는 마지막 로컬 백업(`terraform.tfstate.pre-backend-*`, gitignored, Mac 로컬)으로 `backend`를 임시 `local`로 되돌려 사용.
