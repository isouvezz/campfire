# ============================================
# Campfire STT Host (docs/stt-pipeline.md Phase 1)
#
# Daglo 도커(Vosk WebSocket) 풀을 운영하는 전용 호스트.
# 데이터 플레인은 브라우저 → 이 호스트(WSS) 직결, Campfire 백엔드는 음성 트래픽 0바이트.
#
# 운영 terraform(infra/terraform/)과 분리된 별도 state (campfire/stt/terraform.tfstate).
# VCN/subnet/security list는 운영 인프라가 만든 것을 data source로 재사용.
#
# Phase 1: 1대 (count=1), Daglo 컨테이너 1개 = 3슬롯. 동시 강의 ≤3개 처리 가능.
# Phase 2: count 상향, daglo-2~4 컨테이너 추가 (cloud-init-stt.yml extends 패턴).
#
# 호스트 이름 규약: instance-prod-campfire-stt-{N} (1-based).
#
# 업로드 방식: Daglo 코드 무수정 + 호스트 systemd 타이머(sidecar uploader)가
# /opt/stt/conversations를 5분 주기로 OCI S3-compat 엔드포인트로 sync +
# Campfire /api/v1/stt/upload-complete 콜백(HMAC-SHA256). Jigasi 운영 패턴 그대로.
# ============================================

resource "oci_core_instance" "stt" {
  count               = var.stt_host_count
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[0].name
  compartment_id      = var.compartment_ocid
  shape               = var.stt_instance_shape
  display_name        = "instance-prod-campfire-stt-${count.index + 1}"

  shape_config {
    ocpus         = var.stt_instance_ocpus
    memory_in_gbs = var.stt_instance_memory_gb
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ubuntu.images[0].id
    boot_volume_size_in_gbs = var.stt_boot_volume_gb
  }

  create_vnic_details {
    subnet_id        = data.oci_core_subnets.campfire.subnets[0].id
    assign_public_ip = true
    display_name     = "campfire-stt-${count.index + 1}-vnic"
    hostname_label   = "campfire-stt-${count.index + 1}"
  }

  metadata = {
    ssh_authorized_keys = file(pathexpand(var.ssh_public_key_path))
    user_data = base64encode(templatefile("${path.module}/cloud-init-stt.yml", {
      daglo_api_key       = var.daglo_api_key
      daglo_server        = var.daglo_server
      stt_callback_secret = var.stt_callback_secret
      campfire_api_url    = var.campfire_api_url
      # 리코실러 스크립트를 base64로 주입(이스케이프 불필요·repo 단일 출처).
      autoscaler_sh_b64 = filebase64("${path.module}/stt-autoscaler.sh")
      oci_namespace     = var.oci_namespace
      oci_region        = var.region
      oci_bucket        = var.oci_bucket
      oci_access_key    = var.oci_access_key
      oci_secret_key    = var.oci_secret_key
      node_index        = count.index + 1
    }))
  }

  freeform_tags = {
    project = "campfire"
    env     = "production"
    role    = "stt"
  }

  # source_details/metadata 변경 시 in-place update 충돌 방지 (운영 인스턴스 동일 패턴).
  lifecycle {
    ignore_changes = [
      source_details,
      metadata,
    ]
  }
}
