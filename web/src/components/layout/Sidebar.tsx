import { Link, useLocation } from 'react-router';
import { Plus, Wrench } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useShortcuts } from '@/hooks/useShortcuts';
import { navTabs, moreNavItems, isTabActive } from './navItems';

const itemClass = (isActive: boolean) =>
  cn(
    'flex flex-col items-center gap-1 rounded-md px-1 py-2 text-xs font-medium transition-colors lg:flex-row lg:gap-3 lg:rounded-full lg:px-3 lg:py-3 lg:text-sm',
    isActive
      ? 'bg-accent text-accent-foreground'
      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
  );

/** Desktop navigation. On tablets it narrows to a rail with the phone's tabs plus Settings. */
export function Sidebar() {
  const location = useLocation();
  useShortcuts();
  const toolsActive =
    location.pathname === '/tools' ||
    moreNavItems.some((i) => location.pathname.startsWith(i.path));

  return (
    <aside
      data-slot="sidebar"
      className="glass-chrome rail:flex fixed top-0 left-0 z-30 hidden h-dvh w-20 shrink-0 flex-col gap-1 overflow-y-auto border-r border-[var(--glass-border)] px-2 py-4 lg:w-60 lg:px-3 lg:py-5"
    >
      {/* Brand */}
      <div className="mb-3 flex items-center justify-center gap-2.5 px-2 lg:mb-4 lg:justify-start">
        <div
          data-slot="brand-mark"
          className="bg-coin font-money flex h-9 w-9 items-center justify-center rounded-full text-sm"
        >
          F
        </div>
        <span
          data-slot="brand-name"
          className="font-heading hidden text-lg font-bold tracking-tight lg:inline"
        >
          Finio
        </span>
      </div>

      {/* Add transaction */}
      <Link
        to="/add-transaction"
        title="Add transaction (N)"
        data-slot="add-button"
        className="bg-grad-primary shadow-glow-primary mb-3 flex shrink-0 items-center justify-center gap-2 self-center rounded-full p-3 text-sm font-semibold text-white transition-transform active:scale-[0.98] lg:self-stretch"
      >
        <Plus size={18} strokeWidth={2.4} />
        <span className="sr-only lg:not-sr-only">Add transaction</span>
      </Link>

      {/* Nav */}
      <nav className="flex flex-col gap-1">
        {navTabs.map((tab) => {
          const isActive = isTabActive(location.pathname, tab.path);
          const Icon = tab.icon;
          return (
            <Link
              key={tab.path}
              to={tab.path}
              aria-current={isActive ? 'page' : undefined}
              data-slot="nav-item"
              className={itemClass(isActive)}
            >
              <Icon size={19} strokeWidth={isActive ? 2.4 : 2} />
              {tab.label === 'Txns' ? (
                <>
                  <span className="lg:hidden">Txns</span>
                  <span className="hidden lg:inline">Transactions</span>
                </>
              ) : (
                tab.label
              )}
            </Link>
          );
        })}
        <Link
          to="/tools"
          aria-current={toolsActive ? 'page' : undefined}
          data-slot="nav-item"
          className={cn(itemClass(toolsActive), 'lg:hidden')}
        >
          <Wrench size={19} strokeWidth={toolsActive ? 2.4 : 2} />
          Tools
        </Link>
      </nav>

      {/* Tools */}
      <p className="text-muted-foreground mt-4 hidden px-3 pb-1 text-xs font-medium lg:block">
        Tools
      </p>
      <nav className="hidden flex-col gap-1 lg:flex">
        {moreNavItems.map((item) => {
          const isActive = location.pathname.startsWith(item.path);
          const Icon = item.icon;
          return (
            <Link
              key={item.path}
              to={item.path}
              aria-current={isActive ? 'page' : undefined}
              data-slot="nav-item"
              className={itemClass(isActive)}
            >
              <Icon size={19} strokeWidth={isActive ? 2.4 : 2} />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
