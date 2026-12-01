import { Link, useLocation } from 'react-router-dom';
import { CalendarDays, Camera, Home, LayoutDashboard, Settings } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function MobileNavigation() {
    const { user } = useAuth();
    const location = useLocation();
    if (!user) return null;
    const isAdmin = user.role === 'owner' || user.role === 'manager';
    const items = isAdmin ? [
        ['Dashboard', '/admin/dashboard?tab=overview', LayoutDashboard, 'overview'],
        ['Bookings', '/admin/dashboard?tab=bookings', CalendarDays, 'bookings'],
        ['Availability', '/admin/dashboard?tab=availability', CalendarDays, 'availability'],
        ['Gallery', '/admin/dashboard?tab=photos', Camera, 'photos'],
        ['Settings', '/admin/dashboard?tab=settings', Settings, 'settings'],
    ] : [
        ['Home', '/', Home],
        ['Portfolio', '/portfolio', Camera],
        ['Bookings', '/portal', CalendarDays],
    ];
    const currentTab = new URLSearchParams(location.search).get('tab') || 'overview';
    return <nav aria-label="Mobile navigation" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-blue-100 bg-white shadow-lg pb-[env(safe-area-inset-bottom)] md:hidden">
        {items.map(([label, to, Icon, tab]) => {
            const active = tab ? location.pathname === '/admin/dashboard' && currentTab === tab : location.pathname === to;
            return <Link key={label} to={to} aria-current={active ? 'page' : undefined}
                className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[10px] ${active ? 'text-blue-700 font-bold' : 'text-slate-600'}`}>
                <Icon className="h-5 w-5" aria-hidden="true"/><span>{label}</span>
            </Link>;
        })}
    </nav>;
}
