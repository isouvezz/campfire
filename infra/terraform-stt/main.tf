# ============================================
# 기존 운영 인프라 참조 (data source)
# 운영 terraform(infra/terraform/)이 만든 VCN/subnet/security list를 그대로 재사용.
# STT 호스트만 새로 prov, 네트워크는 공유 → blast radius 최소.
# ============================================

data "oci_identity_availability_domains" "ads" {
  compartment_id = var.tenancy_ocid
}

data "oci_core_images" "ubuntu" {
  compartment_id           = var.compartment_ocid
  operating_system         = "Canonical Ubuntu"
  operating_system_version = "22.04"
  shape                    = var.stt_instance_shape
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

data "oci_core_vcns" "campfire" {
  compartment_id = var.compartment_ocid
  display_name   = var.vcn_display_name
}

data "oci_core_subnets" "campfire" {
  compartment_id = var.compartment_ocid
  vcn_id         = data.oci_core_vcns.campfire.virtual_networks[0].id
  display_name   = var.subnet_display_name
}
