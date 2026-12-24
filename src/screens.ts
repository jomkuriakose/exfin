/**
 * All screens except the first one, and the forms. The build puts them in a file of their own, so that a first visit
 * shows something before they have arrived. `ui/screens.ts` loads them.
 * @module
 */
import './designs.css';

export { rolesFor } from './lib/looks';
export { Finder } from './ui/Finder';
export { Watch } from './ui/Watch';
export { NoticesPage } from './pages/notices';
export { LookPage } from './pages/look';
export { BulkForm, TxForm } from './ui/TxForm';
export { JoinPage } from './ui/Friends';
export { AboutPage } from './pages/about';
export { AccountPage, Fetching } from './pages/account';
export { Accounts } from './pages/accounts';
export { AdminPage } from './pages/admin';
export { BackupPage } from './pages/backup';
export { Budgets } from './pages/budgets';
export { Forecast } from './pages/forecast';
export { GstPage } from './pages/gst';
export { HelpPage } from './pages/help';
export { Home } from './pages/home';
export { ImportPage } from './pages/import';
export { Insights } from './pages/insights';
export { Investments } from './pages/investments';
export { PeoplePage } from './pages/people';
export { PrivacyPage } from './pages/privacy';
export { RecurringPage } from './pages/recurring';
export { Retirement } from './pages/retirement';
export { Rules } from './pages/rules';
export { SecurityPage } from './pages/security';
export { SettingsPage } from './pages/settings';
export { SharedPage } from './pages/shared';
export { TaxPage } from './pages/tax';
export { Tags } from './pages/tags';
export { Transactions } from './pages/transactions';
