const QR_STATUS_LABEL = { active: 'Active', inactive: 'Inactive', replaced: 'Replaced', none: 'No QR code' }

/** Badge for a vehicle: active only when the vehicle and its QR code are active. */
export function vehicleStatus(vehicle) {
  if (!vehicle || vehicle.status !== 'active') return { tone: 'inactive', label: 'Inactive' }
  if (vehicle.qrStatus !== 'active') {
    return { tone: 'inactive', label: `QR ${QR_STATUS_LABEL[vehicle.qrStatus] ?? 'inactive'}` }
  }
  return { tone: 'active', label: 'Active' }
}
