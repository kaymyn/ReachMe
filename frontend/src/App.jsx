import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import { AppFrame, NotFound, RedirectIfOwner, RequireOwner } from './components/layout'
import { CreateAccount, Login, OwnerHome } from './pages/owner/AuthPages'
import {
  ChangePassword, DeactivateAccount, EditEmail, EditPhone, ManageVehicles, Settings,
} from './pages/owner/SettingsPages'
import { NotificationPreferences, RegisterVehicle, SmsConsent } from './pages/owner/SetupPages'
import {
  Dashboard, QrCodePage, ReportDetails, ReportHistory, Reports,
} from './pages/owner/VehiclePages'
import {
  AdditionalInformation, ChooseIssue, ContactInsurance, DamageResponsibility, ReportFlow, ThankYou,
} from './pages/reporter/ReportFlow'

// development-only paint mask checker; removed from production builds
const PaintMaskLab = import.meta.env.DEV ? lazy(() => import('./dev/PaintMaskLab')) : null

export default function App() {
  return (
    <Routes>
      {PaintMaskLab && (
        <Route path="dev/paint-masks" element={<Suspense fallback={null}><PaintMaskLab /></Suspense>} />
      )}
      <Route element={<AppFrame />}>
        {/* public reporter flow: the URL printed in every QR code */}
        <Route path="report/:qrCode" element={<ReportFlow />}>
          <Route index element={<ChooseIssue />} />
          <Route path="damage" element={<DamageResponsibility />} />
          <Route path="details" element={<AdditionalInformation />} />
          <Route path="insurance" element={<ContactInsurance />} />
          <Route path="thanks" element={<ThankYou />} />
        </Route>

        {/* owner entry points */}
        <Route index element={<RedirectIfOwner><OwnerHome /></RedirectIfOwner>} />
        <Route path="login" element={<RedirectIfOwner><Login /></RedirectIfOwner>} />
        <Route path="create-account" element={<RedirectIfOwner><CreateAccount /></RedirectIfOwner>} />

        {/* signed-in owner */}
        <Route element={<RequireOwner />}>
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="reports" element={<Reports />} />
          <Route path="reports/:reportId" element={<ReportDetails />} />
          <Route path="history" element={<ReportHistory />} />
          <Route path="qr" element={<QrCodePage />} />
          <Route path="vehicles/new" element={<RegisterVehicle />} />
          <Route path="settings" element={<Settings />} />
          <Route path="settings/notifications" element={<NotificationPreferences />} />
          <Route path="settings/sms" element={<SmsConsent />} />
          <Route path="settings/phone" element={<EditPhone />} />
          <Route path="settings/email" element={<EditEmail />} />
          <Route path="settings/password" element={<ChangePassword />} />
          <Route path="settings/vehicles" element={<ManageVehicles />} />
          <Route path="settings/deactivate" element={<DeactivateAccount />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
