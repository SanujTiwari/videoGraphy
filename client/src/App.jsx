import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { lazy, Suspense, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { NotificationProvider } from './context/NotificationContext';
import { BookingProvider } from './context/BookingContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { NotificationToast } from './components/NotificationToast';
import { InstallApp } from './components/InstallApp';
import { MobileNavigation } from './components/MobileNavigation';
import { MultiStepBookingModal } from './components/MultiStepBookingModal';
const Home = lazy(() => import('./pages/Home').then((m) => ({ default: m.Home })));
const About = lazy(() => import('./pages/About').then((m) => ({ default: m.About })));
const Services = lazy(() => import('./pages/Services').then((m) => ({ default: m.Services })));
const Packages = lazy(() => import('./pages/Packages').then((m) => ({ default: m.Packages })));
const Portfolio = lazy(() => import('./pages/Portfolio').then((m) => ({ default: m.Portfolio })));
const Albums = lazy(() => import('./pages/Albums').then((m) => ({ default: m.Albums })));
const Feedback = lazy(() => import('./pages/Feedback').then((m) => ({ default: m.Feedback })));
const Contact = lazy(() => import('./pages/Contact').then((m) => ({ default: m.Contact })));
const Track = lazy(() => import('./pages/Track').then((m) => ({ default: m.Track })));
const Login = lazy(() => import('./pages/Login').then((m) => ({ default: m.Login })));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword').then((m) => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => import('./pages/ResetPassword').then((m) => ({ default: m.ResetPassword })));
const AdminEmailChange = lazy(() => import('./pages/AdminEmailChange').then((m) => ({ default: m.AdminEmailChange })));
const Portal = lazy(() => import('./pages/Portal').then((m) => ({ default: m.Portal })));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const ClientGallery = lazy(() => import('./pages/ClientGallery').then((m) => ({ default: m.ClientGallery })));
function ScrollToTop() {
    const { pathname } = useLocation();
    useEffect(() => {
        window.scrollTo(0, 0);
    }, [pathname]);
    return null;
}
function RequireRole({ roles, children }) {
    const { user, isLoading } = useAuth();
    if (isLoading)
        return <div className="py-32 text-center text-charcoal-500">Loading...</div>;
    if (!user)
        return <Navigate to="/login" replace/>;
    if (!roles.includes(user.role))
        return <Navigate to="/" replace/>;
    return children;
}
function Layout() {
    const { pathname } = useLocation();
    const isAdmin = pathname.startsWith('/admin');
    return (<div className="min-h-screen flex flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
      <Navbar />
      <main className="flex-1">
        <Suspense fallback={<div className="max-w-7xl mx-auto px-4 py-16 space-y-6 animate-pulse"><div className="h-10 bg-gold-100/70 rounded-2xl w-1/3 mx-auto"/><div className="grid sm:grid-cols-3 gap-6"><div className="h-56 bg-gold-100/50 rounded-3xl"/><div className="h-56 bg-gold-100/50 rounded-3xl"/><div className="h-56 bg-gold-100/50 rounded-3xl"/></div></div>}>
        <div key={pathname} className="page-transition-enter">
        <Routes>
          <Route path="/" element={<Home />}/>
          <Route path="/about" element={<About />}/>
          <Route path="/services" element={<Services />}/>
          <Route path="/packages" element={<Packages />}/>
          <Route path="/gallery" element={<Portfolio />}/>
          <Route path="/portfolio" element={<Navigate to="/gallery" replace />}/>
          <Route path="/albums" element={<Albums />}/>
          <Route path="/feedback" element={<Feedback />}/>
          <Route path="/contact" element={<Contact />}/>
          <Route path="/track" element={<Track />}/>
          <Route path="/gallery/client/:token" element={<ClientGallery />}/>
          <Route path="/login" element={<Login />}/>
          <Route path="/forgot-password" element={<ForgotPassword />}/>
          <Route path="/reset-password" element={<ResetPassword />}/>
          <Route path="/admin/email-change" element={<AdminEmailChange />}/>
          <Route path="/portal" element={<RequireRole roles={['customer', 'owner', 'manager']}><Portal /></RequireRole>}/>
          <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="/admin/dashboard" element={<RequireRole roles={['owner', 'manager', 'admin']}><AdminDashboard /></RequireRole>}/>
          <Route path="*" element={<Navigate to="/" replace/>}/>
        </Routes>
        </div>
        </Suspense>
      </main>
      {!isAdmin && <Footer />}
      <NotificationToast />
      <InstallApp />
      <MobileNavigation />
      <MultiStepBookingModal />
    </div>);
}
export default function App() {
    return (<ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <NotificationProvider>
            <BookingProvider>
              <ScrollToTop />
              <Layout />
            </BookingProvider>
          </NotificationProvider>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>);
}
