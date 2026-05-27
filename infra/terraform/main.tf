# ============================================
# Campfire OCI Infrastructure
# VM 1대에 Docker Compose로 전체 스택 배포
# ============================================

# --- Ubuntu 22.04 이미지 조회 (ARM) ---
data "oci_core_images" "ubuntu" {
  compartment_id           = var.compartment_ocid
  operating_system         = "Canonical Ubuntu"
  operating_system_version = "22.04"
  shape                    = var.instance_shape
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

# ============================================
# 네트워크: VCN + Public Subnet
# ============================================

resource "oci_core_vcn" "campfire" {
  compartment_id = var.compartment_ocid
  cidr_blocks    = [var.vcn_cidr]
  display_name   = "campfire-vcn"
  dns_label      = "campfire"
}

resource "oci_core_internet_gateway" "campfire" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campfire.id
  display_name   = "campfire-igw"
  enabled        = true
}

resource "oci_core_route_table" "campfire" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campfire.id
  display_name   = "campfire-rt"

  route_rules {
    destination       = "0.0.0.0/0"
    network_entity_id = oci_core_internet_gateway.campfire.id
  }
}

resource "oci_core_security_list" "campfire" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campfire.id
  display_name   = "campfire-sl"

  # --- Egress: 전체 허용 ---
  egress_security_rules {
    protocol    = "all"
    destination = "0.0.0.0/0"
  }

  # --- Ingress: SSH ---
  ingress_security_rules {
    protocol = "6" # TCP
    source   = "0.0.0.0/0"
    tcp_options {
      min = 22
      max = 22
    }
  }

  # --- Ingress: HTTP ---
  ingress_security_rules {
    protocol = "6"
    source   = "0.0.0.0/0"
    tcp_options {
      min = 80
      max = 80
    }
  }

  # --- Ingress: HTTPS ---
  ingress_security_rules {
    protocol = "6"
    source   = "0.0.0.0/0"
    tcp_options {
      min = 443
      max = 443
    }
  }

  # --- Ingress: LiveKit API (WebSocket) ---
  ingress_security_rules {
    protocol = "6"
    source   = "0.0.0.0/0"
    tcp_options {
      min = 7880
      max = 7880
    }
  }

  # --- Ingress: LiveKit RTC (TCP) ---
  ingress_security_rules {
    protocol = "6"
    source   = "0.0.0.0/0"
    tcp_options {
      min = 7881
      max = 7881
    }
  }

  # --- Ingress: LiveKit RTC (UDP) ---
  # Sprint 2 (livekit-1 분리): 단일 7882 → 표준 50000-60000 범위 확장.
  # 1000 동접 + 200명 강의 안정성 위해 UDP 충분히 확보.
  ingress_security_rules {
    protocol = "17" # UDP
    source   = "0.0.0.0/0"
    udp_options {
      min = 50000
      max = 60000
    }
  }

  # --- Ingress: LiveKit prometheus_port (subnet 내부, prometheus scrape용) ---
  ingress_security_rules {
    protocol = "6"
    source   = var.subnet_cidr
    tcp_options {
      min = 6789
      max = 6789
    }
  }

  # --- Ingress: Socket.io API 서버 (내부 디버깅용, 추후 제거 가능) ---
  ingress_security_rules {
    protocol = "6"
    source   = "0.0.0.0/0"
    tcp_options {
      min = 3001
      max = 3001
    }
  }

  # --- Ingress: Redis (subnet 내부에서만, ADR-007 Phase 1 egress 워커용) ---
  # egress 호스트가 web-1의 redis(6379)에 분산 큐로 작업 받음. public 노출 절대 금지.
  ingress_security_rules {
    protocol = "6"
    source   = var.subnet_cidr
    tcp_options {
      min = 6379
      max = 6379
    }
  }

  # --- Ingress: web 컨테이너 3000 (subnet 내부, Sprint 2 livekit webhook용) ---
  # livekit-1이 web-1의 web 컨테이너(/api/v1/livekit/webhook)에 직접 호출.
  # 이전엔 docker network 내부 webhook이라 외부 노출 불필요했음.
  ingress_security_rules {
    protocol = "6"
    source   = var.subnet_cidr
    tcp_options {
      min = 3000
      max = 3000
    }
  }

  # --- Ingress: node-exporter (subnet 내부, prometheus scrape용) ---
  # web-1의 prometheus가 egress/livekit 호스트의 node-exporter에서 host metric 수집.
  ingress_security_rules {
    protocol = "6"
    source   = var.subnet_cidr
    tcp_options {
      min = 9100
      max = 9100
    }
  }

  # --- Ingress: cadvisor (subnet 내부, prometheus scrape용) ---
  ingress_security_rules {
    protocol = "6"
    source   = var.subnet_cidr
    tcp_options {
      min = 8080
      max = 8080
    }
  }
}

resource "oci_core_subnet" "campfire" {
  compartment_id    = var.compartment_ocid
  vcn_id            = oci_core_vcn.campfire.id
  cidr_block        = var.subnet_cidr
  display_name      = "campfire-public-subnet"
  dns_label         = "public"
  route_table_id    = oci_core_route_table.campfire.id
  security_list_ids = [oci_core_security_list.campfire.id]
}

# ============================================
# Compute: VM Instance
# ============================================

resource "oci_core_instance" "campfire" {
  compartment_id      = var.compartment_ocid
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[0].name
  shape               = var.instance_shape
  display_name        = var.instance_name

  shape_config {
    ocpus         = var.instance_ocpus
    memory_in_gbs = var.instance_memory_gb
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ubuntu.images[0].id
    boot_volume_size_in_gbs = var.boot_volume_gb
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.campfire.id
    assign_public_ip = true
    display_name     = "campfire-vnic"
  }

  metadata = {
    ssh_authorized_keys = file(pathexpand(var.ssh_public_key_path))
    user_data = base64encode(templatefile("${path.module}/cloud-init.yml", {
      # cloud-init에서 사용할 변수 (없음 — 스크립트 내장)
    }))
  }

  freeform_tags = {
    project = "campfire"
    env     = "production"
  }

  # 운영 중 인스턴스 보호 — Ubuntu 이미지 OCID가 갱신되면 source_details가 in-place
  # 변경되며 OCI API가 kmsKeyId 같은 신규 필수 필드 검증으로 reject. 실제 운영 중인
  # 인스턴스는 이미 부팅되어 있어 image 변경할 일 없음. metadata(cloud-init)도
  # 첫 부팅 후엔 의미 없음.
  lifecycle {
    ignore_changes = [
      source_details,
      metadata,
    ]
  }
}

# --- Availability Domains 조회 ---
data "oci_identity_availability_domains" "ads" {
  compartment_id = var.tenancy_ocid
}

# ============================================
# Object Storage: 파일 업로드 버킷
# ============================================

data "oci_objectstorage_namespace" "ns" {
  compartment_id = var.compartment_ocid
}

resource "oci_objectstorage_bucket" "uploads" {
  compartment_id = var.compartment_ocid
  namespace      = data.oci_objectstorage_namespace.ns.namespace
  name           = "campfire-uploads"
  access_type    = "ObjectReadWithoutList"
  storage_tier   = "Standard"

  freeform_tags = {
    project = "campfire"
    env     = "production"
  }
}

# Captures 자동 정리 — 6개월 경과 object 자동 DELETE.
# spec: docs/superpowers/specs/2026-05-20-camera-captures.md
# DB row는 apps/api/scheduler/capture-cleanup.ts가 매일 03:30 KST에 별도 정리.
resource "oci_objectstorage_object_lifecycle_policy" "uploads_lifecycle" {
  namespace = data.oci_objectstorage_namespace.ns.namespace
  bucket    = oci_objectstorage_bucket.uploads.name

  rules {
    name        = "captures-6month-retention"
    action      = "DELETE"
    is_enabled  = true
    target      = "objects"
    time_amount = 180
    time_unit   = "DAYS"

    object_name_filter {
      inclusion_prefixes = ["captures/"]
    }
  }

  # Postgres 일일 backup 30일 보관.
  # /opt/campfire/infra/scripts/backup-to-oci.sh (운영 root cron, 매일 UTC 18:00 = KST 03:00)가
  # campfire/db/YYYY/MM/DD/ 경로로 업로드. disaster recovery RPO ≈ 1일.
  # 30일 이전 자동 DELETE — 누적 방지 + 비용 통제.
  rules {
    name        = "postgres-backups-30day-retention"
    action      = "DELETE" # provider 5.47부터 필수. 주석 의도(30일 후 삭제)와 동일
    is_enabled  = true
    target      = "objects"
    time_amount = 30
    time_unit   = "DAYS"

    object_name_filter {
      inclusion_prefixes = ["campfire/db/"]
    }
  }
}

# ============================================
# Boot Volume Backup — 운영 인스턴스 자동 스냅샷
# ============================================
# OCI 제공 Bronze preset 사용:
#   - 매일 INCREMENTAL (7일 보관)
#   - 매주 INCREMENTAL (4주 보관)
#   - 매월 FULL (1년 보관)
# 스냅샷은 자동으로 OCI 관리 키로 암호화(at-rest).
# disaster recovery RPO ≈ 1일, 보관 1년 → 인스턴스 손상/실수로 wipe 시 복원 가능.

data "oci_core_volume_backup_policies" "bronze" {
  filter {
    name   = "display_name"
    values = ["bronze"]
  }
}

data "oci_core_boot_volume_attachments" "campfire" {
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[0].name
  compartment_id      = var.compartment_ocid
  instance_id         = oci_core_instance.campfire.id
}

resource "oci_core_volume_backup_policy_assignment" "boot_volume" {
  asset_id  = data.oci_core_boot_volume_attachments.campfire.boot_volume_attachments[0].boot_volume_id
  policy_id = data.oci_core_volume_backup_policies.bronze.volume_backup_policies[0].id
}
