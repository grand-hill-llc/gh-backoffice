import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { RequireAuth, RequireRole } from "./auth/RequireAuth";
import { homeFor, LEAD_ROLES, STAFF } from "./lib/roles";
import AppLayout from "./layout/AppLayout";
import Dashboard from "./pages/Dashboard";
import Login from "./pages/Login";
import Portal from "./pages/Portal";
import ResetPassword from "./pages/ResetPassword";
import LeadConvert from "./pages/leads/LeadConvert";
import LeadDetail from "./pages/leads/LeadDetail";
import LeadForm from "./pages/leads/LeadForm";
import LeadList from "./pages/leads/LeadList";
import ProjectDetail from "./pages/projects/ProjectDetail";
import ProjectForm from "./pages/projects/ProjectForm";
import ProjectList from "./pages/projects/ProjectList";
import BidDetail from "./pages/bids/BidDetail";
import BidForm from "./pages/bids/BidForm";
import BidList from "./pages/bids/BidList";
import ClientDetail from "./pages/clients/ClientDetail";
import ClientForm from "./pages/clients/ClientForm";
import ClientList from "./pages/clients/ClientList";
import SubcontractorDetail from "./pages/subcontractors/SubcontractorDetail";
import SubcontractorForm from "./pages/subcontractors/SubcontractorForm";
import SubcontractorList from "./pages/subcontractors/SubcontractorList";
import SettingsPage from "./pages/Settings";
import Exports from "./pages/Exports";
import ContentCalendar from "./pages/content/ContentCalendar";
import PostForm from "./pages/content/PostForm";
import BidProposal from "./pages/bids/BidProposal";
import PublicProposal from "./pages/PublicProposal";
import Team from "./pages/Team";
import Subscribers from "./pages/Subscribers";

function Home() {
  const { profile } = useAuth();
  return <Navigate to={profile ? homeFor(profile.role) : "/login"} replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/restablecer" element={<ResetPassword />} />
          {/* Client proposal link: public, the token is the key. */}
          <Route path="/p/:token" element={<PublicProposal />} />

          <Route element={<RequireAuth />}>
            {/* Printable proposal: staff only, without the app's sidebar. */}
            <Route element={<RequireRole allow={STAFF} />}>
              <Route path="/bids/:id/propuesta" element={<BidProposal />} />
            </Route>

            <Route element={<AppLayout />}>
              <Route index element={<Home />} />

              {/* Leads: also the outside reviewer (0023), who can't create or convert them. */}
              <Route element={<RequireRole allow={LEAD_ROLES} />}>
                <Route path="/leads" element={<LeadList />} />
                <Route path="/leads/:id" element={<LeadDetail />} />
                <Route path="/leads/:id/editar" element={<LeadForm />} />
              </Route>

              <Route element={<RequireRole allow={STAFF} />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/leads/nuevo" element={<LeadForm />} />
                <Route path="/leads/:id/convertir" element={<LeadConvert />} />
                <Route path="/suscriptores" element={<Subscribers />} />
                <Route path="/bids" element={<BidList />} />
                <Route path="/bids/nuevo" element={<BidForm />} />
                <Route path="/bids/:id" element={<BidDetail />} />
                <Route path="/bids/:id/editar" element={<BidForm />} />
                <Route path="/clientes" element={<ClientList />} />
                <Route path="/clientes/nuevo" element={<ClientForm />} />
                <Route path="/clientes/:id" element={<ClientDetail />} />
                <Route path="/clientes/:id/editar" element={<ClientForm />} />
                <Route path="/subcontratistas" element={<SubcontractorList />} />
                <Route path="/subcontratistas/nuevo" element={<SubcontractorForm />} />
                <Route path="/subcontratistas/:id" element={<SubcontractorDetail />} />
                <Route path="/subcontratistas/:id/editar" element={<SubcontractorForm />} />
                <Route path="/proyectos" element={<ProjectList />} />
                <Route path="/proyectos/nuevo" element={<ProjectForm />} />
                <Route path="/proyectos/:id" element={<ProjectDetail />} />
                <Route path="/proyectos/:id/editar" element={<ProjectForm />} />
                <Route path="/contenido" element={<ContentCalendar />} />
                <Route path="/contenido/nuevo" element={<PostForm />} />
                <Route path="/contenido/:id" element={<PostForm />} />
                <Route path="/exportar" element={<Exports />} />
              </Route>

              <Route element={<RequireRole allow={["super_admin"]} />}>
                <Route path="/equipo" element={<Team />} />
                <Route path="/configuracion" element={<SettingsPage />} />
              </Route>

              <Route element={<RequireRole allow={["subcontractor"]} />}>
                <Route path="/portal" element={<Portal />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
