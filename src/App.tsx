import { useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  CalendarDays,
  CloudRain,
  Compass,
  GitCompare,
  Map as MapIcon,
  Menu,
  Sliders,
  X,
} from 'lucide-react';
import { OverviewSection } from './features/OverviewSection';
import { PlannerSection } from './features/PlannerSection';
import { RiskMapSection } from './features/RiskMapSection';
import { DateExplorerSection } from './features/DateExplorerSection';
import { RouteComparisonSection } from './features/RouteComparisonSection';
import { WeatherSection } from './features/WeatherSection';
import { HistoricalSection } from './features/HistoricalSection';
import { SimulatorSection } from './features/SimulatorSection';
import { MethodologySection } from './features/MethodologySection';

interface NavItem {
  id: string;
  label: string;
  icon: typeof Activity;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'planner', label: 'Plan Your Journey', icon: Compass },
  { id: 'map', label: 'Interactive Risk Map', icon: MapIcon },
  { id: 'explorer', label: 'Travel Date Explorer', icon: CalendarDays },
  { id: 'routes', label: 'Route Comparison', icon: GitCompare },
  { id: 'weather', label: 'Weather Intelligence', icon: CloudRain },
  { id: 'historical', label: 'Historical Analytics', icon: Activity },
  { id: 'simulator', label: 'Scenario Simulator', icon: Sliders },
  { id: 'methodology', label: 'Methodology & Data Sources', icon: BookOpen },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeItem = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  const handleSelectTab = (id: string) => {
    setActiveTab(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F7F8F6] text-[#172B21] flex flex-col lg:flex-row">
      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-[#E2E6E1] bg-white px-4 py-3">
        <span className="text-base font-bold tracking-tight text-[#172B21] whitespace-nowrap">
          PahaadSafe
        </span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#D2D7D3] px-2.5 py-1.5 text-xs font-medium text-[#172B21]"
          aria-label="Toggle navigation"
        >
          {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          <span>{activeItem.label}</span>
        </button>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-40 bg-black/25" onClick={() => setMobileMenuOpen(false)}>
          <nav
            className="w-64 h-full bg-white border-r border-[#E2E6E1] p-4 flex flex-col justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <div className="px-2 pb-3 mb-2 border-b border-[#EEF1ED]">
                <div className="text-base font-bold text-[#172B21]">PahaadSafe</div>
                <div className="text-[11px] text-[#5C6760]">
                  Mountain Travel Intelligence
                </div>
              </div>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    className={`w-full flex items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#EEF4F0] text-[#172B21] border border-[#C8D8CE]'
                        : 'text-[#5C6760] hover:bg-[#F7F8F6] hover:text-[#172B21]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="pt-3 border-t border-[#EEF1ED] text-[11px] text-[#5C6760]">
              Research prototype · Not an official road safety authority.
            </div>
          </nav>
        </div>
      )}

      {/* Desktop Compact Left Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between border-r border-[#E2E6E1] bg-white min-h-screen sticky top-0 max-h-screen">
        <div className="p-5 space-y-5 overflow-y-auto">
          <div className="pb-4 border-b border-[#EEF1ED]">
            <div className="text-lg font-bold tracking-tight text-[#172B21]">
              PahaadSafe
            </div>
            <div className="text-xs text-[#5C6760] mt-0.5">
              Dehradun–Mussoorie GIS Risk Intelligence
            </div>
          </div>

          <nav className="space-y-1" aria-label="Main sections">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`w-full flex items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#EEF4F0] text-[#172B21] border border-[#C8D8CE]'
                      : 'text-[#5C6760] border border-transparent hover:bg-[#F7F8F6] hover:text-[#172B21]'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#496B59]' : 'text-[#5C6760]'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-[#EEF1ED] bg-[#FAFBF9] text-[11px] text-[#5C6760] leading-relaxed">
          Academic decision-support prototype. Always verify official IMD, Uttarakhand PWD &amp; district advisories before mountain travel.
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="hidden lg:flex items-center justify-between border-b border-[#E2E6E1] bg-white px-7 py-3.5">
          <div className="flex items-center gap-2 text-xs text-[#5C6760]">
            <span>PahaadSafe</span>
            <span aria-hidden="true">/</span>
            <span className="font-medium text-[#172B21]">{activeItem.label}</span>
          </div>
          <div className="flex items-center gap-4 text-xs text-[#5C6760]">
            <span>Corridor: SH-01 &amp; Alternates</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => handleSelectTab('planner')}
              className="rounded-md bg-[#496B59] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#3B5748] transition-colors whitespace-nowrap shrink-0"
            >
              Assess Journey
            </button>
          </div>
        </div>

        <main className="flex-1 p-4 sm:p-6 lg:p-7 max-w-[1400px] w-full mx-auto">
          {activeTab === 'overview' && <OverviewSection onNavigate={handleSelectTab} />}
          {activeTab === 'planner' && <PlannerSection />}
          {activeTab === 'map' && <RiskMapSection />}
          {activeTab === 'explorer' && <DateExplorerSection />}
          {activeTab === 'routes' && <RouteComparisonSection />}
          {activeTab === 'weather' && <WeatherSection />}
          {activeTab === 'historical' && <HistoricalSection />}
          {activeTab === 'simulator' && <SimulatorSection />}
          {activeTab === 'methodology' && <MethodologySection />}
        </main>
      </div>
    </div>
  );
}
