import { MatrixHeader } from './MatrixChrome';
import { PopupCapture } from './PopupCapture';
import '../theme/shell.css';
import '../theme/matrix.css';

/** Lightweight popup entry: header + capture form, without the dashboard bundle. */
export function PopupApp() {
  return <div data-surface="popup" className="app-shell app-compact">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <MatrixHeader />
    <PopupCapture />
  </div>;
}
