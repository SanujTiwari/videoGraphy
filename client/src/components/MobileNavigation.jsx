import { Link, useLocation } from 'react-router-dom';
import { Bell, CalendarDays, Camera, Home, LayoutDashboard, LogIn, Package, Search, Settings, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';

export function MobileNavigation() {
  const { user } = useAuth();
  const { unreadCount } = useNotifications();
  const location = useLocation();

  const isAdmin = user && (user.role === 'owner' || user.role === 'manager' || user.role === 'admin');
  const currentTab = new URLSearchParams(location.search).get('tab');

  const items = !user
    ? [
        { label: 'Home', to: '/', Icon: Home, active: location.pathname === '/' },
        { label: 'Packages', to: '/packages', Icon: Package, active: location.pathname === '/packages' },
        { label: 'Gallery', to: '/gallery', Icon: Camera, active: location.pathname === '/gallery' || location.pathname === '/portfolio' },
        { label: 'Track', to: '/track', Icon: Search, active: location.pathname === '/track' },
        { label: 'Sign In', to: '/login', Icon: LogIn, active: location.pathname === '/login' },
      ]
    : isAdmin
    ? [
        { label: 'Dashboard', to: '/admin/dashboard?tab=overview', Icon: LayoutDashboard, active: location.pathname === '/admin/dashboard' && (!currentTab || currentTab === 'overview') },
        { label: 'Bookings', to: '/admin/dashboard?tab=bookings', Icon: CalendarDays, active: location.pathname === '/admin/dashboard' && currentTab === 'bookings' },
        { label: 'Gallery', to: '/admin/dashboard?tab=photos', Icon: Camera, active: location.pathname === '/admin/dashboard' && currentTab === 'photos' },
        { label: 'Alerts', to: '/admin/dashboard?tab=notifications', Icon: Bell, badge: unreadCount, active: location.pathname === '/admin/dashboard' && currentTab === 'notifications' },
        { label: 'Settings', to: '/admin/dashboard?tab=settings', Icon: Settings, active: location.pathname === '/admin/dashboard' && currentTab === 'settings' },
      ]
    : [
        { label: 'Home', to: '/', Icon: Home, active: location.pathname === '/' },
        { label: 'Bookings', to: '/portal?tab=bookings', Icon: CalendarDays, active: location.pathname === '/portal' && (!currentTab || currentTab === 'bookings') },
        { label: 'Gallery', to: '/gallery', Icon: Camera, active: location.pathname === '/gallery' || location.pathname === '/portfolio' },
        { label: 'Updates', to: '/portal?tab=notifications', Icon: Bell, active: location.pathname === '/portal' && currentTab === 'notifications' },
        { label: 'Profile', to: '/portal?tab=profile', Icon: User, active: location.pathname === '/portal' && currentTab === 'profile' },
      ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-40 flex border-t border-gold-200/70 bg-white/95 backdrop-blur-md shadow-[0_-4px_20px_rgba(0,0,0,0.06)] pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden"
    >
      {items.map(({ label, to, Icon, badge, active }) => (
        <Link
          key={label}
          to={to}
          aria-current={active ? 'page' : undefined}
          className={`relative flex min-h-[52px] flex-1 flex-col items-center justify-center gap-1 px-1 py-1 text-[11px] leading-tight transition-colors ${
            active ? 'text-gold-700 font-bold' : 'text-charcoal-600 hover:text-charcoal-900'
          }`}
        >
          <span className="relative inline-flex items-center justify-center">
            <Icon className={`h-5 w-5 ${active ? 'stroke-[2.25]' : ''}`} aria-hidden="true" />
            {badge > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                {badge > 99 ? '99+' : badge}
              </span>
            )}
          </span>
          <span className="truncate max-w-full">{label}</span>
        </Link>
      ))}
    </nav>
  );
}
