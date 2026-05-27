# Terraform — STT 파이프라인 전용

운영 인프라(`infra/terraform/`)와 **분리된 state**로 STT 호스트만 관리합니다. 설계는 `docs/stt-pipeline.md` 참조.

## 왜 분리?

- **Blast radius 최소화**: STT 작업이 운영 web/db/livekit/egress에 영향 0
- **State 격리**: 운영 작업과 동시 진행 가능 (잠금 충돌 0)
- **Secret 최소 의존**: 운영의 `db_admin_password`/`livekit_api_*` 등 무관한 secret 8개 → STT 작업엔 3개만 필요
- **재해 격리**: 누가 STT 작업 중 `terraform destroy`치면 STT VM만 영향, 운영 web/db 안전

운영 VCN/subnet/security list는 data source로 **재사용**하므로 네트워크 일관성은 유지.

## 사전 준비

1. **운영 terraform이 먼저 apply된 상태**여야 함 (`infra/terraform/` 의 VCN/subnet 존재)
2. `terraform.tfvars` 작성 (아래 § 사용법)
3. AWS 환경변수 export (OCI S3-compat backend 인증):
   ```bash
   export AWS_ACCESS_KEY_ID="<oci_access_key 값>"
   export AWS_SECRET_ACCESS_KEY="<oci_secret_key 값>"
   ```

## 사용법

```bash
cd infra/terraform-stt

# 1. terraform.tfvars 작성 (example 복사 후 secret 채우기)
cp terraform.tfvars.example terraform.tfvars
# vi terraform.tfvars  ← 실제 값 채우기

# 2. 백엔드 초기화 (최초 1회 또는 backend 설정 변경 시)
terraform init

# 3. 변경 사항 검증
terraform plan -out=stt.tfplan
# 출력에 'Plan: N to add, 0 to change, 0 to destroy'가 STT 리소스만 나와야 함

# 4. apply
terraform apply stt.tfplan

# 5. 출력 확인
terraform output stt_public_ips
# → ["XXX.XXX.XXX.XXX"]
```

## state

- 백엔드: OCI Object Storage(`campfire-tfstate` 버킷)의 S3-compat
- 키: `campfire/stt/terraform.tfstate` (운영의 `campfire/terraform.tfstate`와 분리)
- 잠금: `use_lockfile=false` (OCI S3 호환 한계). **동시 apply 금지** — 동시 작업자 한 명만 실행.

## 머지된 후 사용자 단계 (Phase 1 검증)

1. `terraform apply` → `stt_public_ips[0]` 확보
2. DNS A 레코드 `stt.campfire.likelion.net` → public IP
3. SSH 후 cloud-init 완료 확인 (`cloud-init status --wait` + `docker ps`)
4. 운영 `.env`에 STT 환경변수 추가:
   - `STT_ENABLED=true`
   - `NEXT_PUBLIC_STT_ENABLED=true`
   - `STT_DAGLO_POOL=[{"id":"daglo-1","url":"wss://stt.campfire.likelion.net/daglo-1","maxSlots":3}]`
   - `STT_CALLBACK_SECRET=<tfvars의 값과 동일>`
5. 메인 서버 재배포 (`./infra/deploy.sh`)
6. 강의실 페이지에 `useStt` 훅 wiring (별도 PR)
7. 30분 라이브 1건 → OCI `campfire-uploads/stt/{course}/...` 도착 + `stt_transcripts` row 확인
8. (운영 전환) certbot으로 self-signed → Let's Encrypt 교체

## 트러블슈팅

- **`terraform plan`이 VCN 못 찾음**: 운영 terraform이 apply 안 됐거나 VCN display_name이 다름. `var.vcn_display_name` 변경 가능.
- **백엔드 init 실패**: AWS_ACCESS_KEY_ID/SECRET 환경변수 누락. 운영 tfvars의 `oci_access_key`/`oci_secret_key`를 export.
- **cloud-init이 docker compose 안 띄움**: SSH로 들어가 `cat /var/log/cloud-init-output.log` 확인. `/opt/stt/.cloud-init-done` 파일 없으면 진행 중.
