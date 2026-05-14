# ============================================
# Campfire LiveKit (SFU) Host (ADR-005 Phase 2.0)
#
# 단일 host로 시작 (count=1). 추후 ADR-005 Phase 3 진입 시 N대 분산.
# spec 2026-05-08-sfu-separation 기준 16 OCPU / 64 GB.
#
# 호스트 이름 규약: instance-prod-campfire-livekit-{N} (1-based).
# ============================================

resource "oci_core_instance" "livekit" {
  count               = var.livekit_host_count
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[0].name
  compartment_id      = var.compartment_ocid
  shape               = var.livekit_instance_shape
  display_name        = "instance-prod-campfire-livekit-${count.index + 1}"

  shape_config {
    ocpus         = var.livekit_instance_ocpus
    memory_in_gbs = var.livekit_instance_memory_gb
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ubuntu.images[0].id
    boot_volume_size_in_gbs = var.livekit_boot_volume_gb
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.campfire.id
    assign_public_ip = true
    display_name     = "campfire-livekit-${count.index + 1}-vnic"
    hostname_label   = "campfire-livekit-${count.index + 1}"
  }

  metadata = {
    ssh_authorized_keys = file(pathexpand(var.ssh_public_key_path))
    user_data = base64encode(templatefile("${path.module}/cloud-init-livekit.yml", {
      web_private_ip     = oci_core_instance.campfire.private_ip
      livekit_api_key    = var.livekit_api_key
      livekit_api_secret = var.livekit_api_secret
      app_url            = var.app_url
      node_index         = count.index + 1
    }))
  }

  freeform_tags = {
    project = "campfire"
    env     = "production"
    role    = "livekit"
  }

  # source_details/metadata 변경 시 in-place update 충돌 방지 (Sprint 1과 동일 패턴)
  lifecycle {
    ignore_changes = [
      source_details,
      metadata,
    ]
  }
}
