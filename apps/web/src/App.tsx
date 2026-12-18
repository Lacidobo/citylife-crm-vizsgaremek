import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppLayout } from "./components/AppLayout";
import { PdfViewerHost } from "./components/PdfViewerHost";
import { ToastProvider } from "./components/Toast";
import { legacyRedirect } from "./lib/links";
import { Admin } from "./pages/Admin";
import { Audit } from "./pages/Audit";
import { BusinessSearch } from "./pages/BusinessSearch";
import { CalendarPage } from "./pages/Calendar";
import { Dashboard } from "./pages/Dashboard";
import { Documents } from "./pages/Documents";
import { FreshMeat } from "./pages/FreshMeat";
import { LeadDetail } from "./pages/LeadDetail";
import { Leads } from "./pages/Leads";
import { NewLead } from "./pages/NewLead";
import { NotFound } from "./pages/NotFound";
import { NotificationsPage } from "./pages/NotificationsPage";
import { OfficeBookingsPage } from "./pages/OfficeBookings";
import { PartnerDetailPage, PartnersPage } from "./pages/Partners";
import { OrientRedirect, ProjectPage } from "./pages/Project";
import { Projects } from "./pages/Projects";
import { Properties } from "./pages/Properties";
import { Settings } from "./pages/Settings";
import { TasksPage } from "./pages/Tasks";
import { Team } from "./pages/Team";

/** Főoldal; a régi push-hivatkozásokat (`/?lead=…`, `/?filter=due`) a v2 útvonalára irányítja. */
function Home() {
  const { pathname, search } = useLocation();
  const target = legacyRedirect(pathname, search);
  return target ? <Navigate to={target} replace /> : <Dashboard />;
}

export function App() {
  return (
    <ToastProvider>
      <PdfViewerHost />
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<Home />} />
          <Route path="ugyfelek" element={<Leads />} />
          <Route path="partnerek" element={<PartnersPage />} />
          <Route path="partnerek/:id" element={<PartnerDetailPage />} />
          <Route path="feladatok" element={<TasksPage />} />
          <Route path="ugyfelek/uj" element={<NewLead />} />
          <Route path="ugyfelek/:id" element={<LeadDetail />} />
          <Route path="munkatarsak" element={<Team />} />
          <Route path="ingatlanok" element={<Properties />} />
          <Route path="fresh-meat" element={<FreshMeat />} />
          <Route path="orient" element={<OrientRedirect />} />
          <Route path="projektek" element={<Projects />} />
          <Route path="projektek/:projectId" element={<ProjectPage />} />
          <Route path="uzleti-hirdetok" element={<BusinessSearch />} />
          <Route path="naptar" element={<CalendarPage />} />
          <Route path="irodafoglalas" element={<OfficeBookingsPage />} />
          <Route path="dokumentumok" element={<Documents />} />
          <Route path="audit" element={<Audit />} />
          <Route path="ertesitesek" element={<NotificationsPage />} />
          <Route path="beallitasok" element={<Settings />} />
          <Route path="admin" element={<Admin />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </ToastProvider>
  );
}
