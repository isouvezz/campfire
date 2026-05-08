# ============================================
# Campfire Egress Worker Hosts (ADR-007 Phase 1)
#
# count 변수로 N대 prov. Phase 1: 1대 (24 OCPU / 32 GB).
# 메인 서버의 redis(6379) 분산 큐를 통해 LiveKit egress 작업을 받음.
# 운영자는 SSH로만 접근, 외부 inbound 7880/UDP는 livekit-1 호스트가 담당
# (Sprint 2). egress는 redis pull 패턴이라 외부 접속 룰 불필요.
#
# 호스트 이름 규약: instance-prod-campfire-egress-{N} (1-based).
# ============================================

resource "oci_core_instance" "egress" {
  count               = var.egress_worker_count
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[0].name
  compartment_id      = var.compartment_ocid
  shape               = var.egress_instance_shape
  display_name        = "instance-prod-campfire-egress-${count.index + 1}"

  shape_config {
    ocpus         = var.egress_instance_ocpus
    memory_in_gbs = var.egress_instance_memory_gb
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ubuntu.images[0].id
    boot_volume_size_in_gbs = var.egress_boot_volume_gb
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.campfire.id
    assign_public_ip = true
    display_name     = "campfire-egress-${count.index + 1}-vnic"
    hostname_label   = "campfire-egress-${count.index + 1}"
  }

  metadata = {
    ssh_authorized_keys = file(pathexpand(var.ssh_public_key_path))
    user_data = base64encode(templatefile("${path.module}/cloud-init-egress.yml", {
      web_private_ip      = oci_core_instance.campfire.private_ip
      livekit_private_ip  = oci_core_instance.livekit[0].private_ip
      livekit_api_key     = var.livekit_api_key
      livekit_api_secret  = var.livekit_api_secret
      oci_namespace       = var.oci_namespace
      oci_region          = var.region
      oci_bucket          = var.oci_bucket
      oci_access_key      = var.oci_access_key
      oci_secret_key      = var.oci_secret_key
    }))
  }

  freeform_tags = {
    project = "campfire"
    env     = "production"
    role    = "egress"
  }

  # source_details/metadata 변경 시 in-place update 충돌 방지 (web-1과 동일 패턴).
  # cloud-init은 첫 부팅에만 의미 있어 변경 무시해도 무관 (실제 변경은 destroy + recreate로
  # 사용자가 명시적으로 요청 시).
  lifecycle {
    ignore_changes = [
      source_details,
      metadata,
    ]
  }
}
