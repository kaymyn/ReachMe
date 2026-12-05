# SYSTEM ADMINISTRATOR FUNCTIONS (user stories A1-A4)
# The administrator requirements are enforced by shared code rather than a
# separate admin screen:
#   A1 unique QR codes          qr_codes.generate_qr_code / create_vehicle_qr
#   A2 secure QR ownership      common.require_owner and the ownership checks
#                               in vehicle_owner.py and qr_codes.py
#   A3 spam and abuse limits    common.py login throttling, reporter.py
#                               duplicate-submission protection and field limits
#   A4 stored records           reports and notifications tables (reporter.py,
#                               app/notifications/dispatcher.py)
