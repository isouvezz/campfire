# ============================================
# OCI Database with PostgreSQL (managed, HA)
# spec: docs/superpowers/specs/2026-05-26-db-separation-design.md
# plan: docs/superpowers/plans/2026-05-26-db-separation.md
#
# ⚠️ apply 전 필수:
#   1) 이 모듈은 기존 운영 state가 있는 환경에서만 apply할 것. state 없는 체크아웃에서
#      apply하면 기존 리소스를 인식 못 해 재생성 시도(파괴적). 반드시 `terraform plan`으로
#      "신규 추가만, 기존 변경 없음"을 확인 후 apply.
#   2) `terraform init -upgrade`로 oci provider(~>5.0)에 oci_psql_db_system 포함 버전 확보.
#      아래 sub-block 필드명(storage_details/credentials)은 설치된 provider 버전의
#      registry 문서로 한 번 검증할 것(메이저 버전 간 스키마 차이 가능).
#   3) tfvars에 db_admin_password(민감) 설정. CA 인증서(dbsystem.pub)는 apply 후 콘솔에서 다운로드.
# ============================================

# --- DB 전용 private subnet (인터넷 노출 차단) ---
resource "oci_core_route_table" "db_private" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campfire.id
  display_name   = "campfire-db-private-rt"
  # VCN 내부(앱 subnet ↔ DB subnet) 통신은 implicit local route로 충분.
  # IGW/NAT 경로를 두지 않아 DB subnet은 인터넷 아웃바운드도 없음(보안).
}

resource "oci_core_security_list" "db" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campfire.id
  display_name   = "campfire-db-seclist"

  # Egress: VCN 내부만 (인터넷 불필요).
  egress_security_rules {
    destination = var.vcn_cidr
    protocol    = "all"
  }

  # Ingress: 앱(public) subnet에서 PostgreSQL :5432 만 허용.
  ingress_security_rules {
    protocol = "6" # TCP
    source   = var.subnet_cidr
    tcp_options {
      min = 5432
      max = 5432
    }
  }
}

resource "oci_core_subnet" "db_private" {
  compartment_id             = var.compartment_ocid
  vcn_id                     = oci_core_vcn.campfire.id
  cidr_block                 = var.db_subnet_cidr
  display_name               = "campfire-db-private-subnet"
  dns_label                  = "db"
  prohibit_public_ip_on_vnic = true
  route_table_id             = oci_core_route_table.db_private.id
  security_list_ids          = [oci_core_security_list.db.id]
}

# --- managed PostgreSQL (HA: instance_count=2, regional) ---
resource "oci_psql_db_system" "campfire" {
  compartment_id              = var.compartment_ocid
  display_name                = "campfire-db"
  db_version                  = var.db_pg_version     # "16"
  shape                       = var.db_shape          # "PostgreSQL.VM.Standard.E4.Flex"
  instance_count              = var.db_instance_count # 2 (HA)
  instance_ocpu_count         = var.db_ocpu_count     # 4
  instance_memory_size_in_gbs = var.db_memory_gbs     # 32

  # storage_details (oci provider 5.47 스키마 기준).
  # ap-seoul-1은 단일 AD 리전 → regional durability 미지원. AD-local + AD 지정.
  # HA(instance_count=2)는 같은 AD의 다른 Fault Domain에 standby 배치.
  storage_details {
    system_type           = "OCI_OPTIMIZED_STORAGE"
    is_regionally_durable = false
    availability_domain   = data.oci_identity_availability_domains.ads.availability_domains[0].name
    iops                  = var.db_storage_iops # shape/용량에 맞춰 산정
  }

  network_details {
    subnet_id = oci_core_subnet.db_private.id
  }

  # credentials: 관리자 계정. password는 민감 변수.
  credentials {
    username = var.db_admin_username
    password_details {
      password_type = "PLAIN_TEXT"
      password      = var.db_admin_password
    }
  }
}

# 접속 엔드포인트(FQDN/IP) 조회 — DATABASE_URL/DIRECT_URL 구성에 사용.
data "oci_psql_db_system_connection_detail" "campfire" {
  db_system_id = oci_psql_db_system.campfire.id
}
