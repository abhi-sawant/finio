import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';

const TYPING = 'input, textarea, select, [contenteditable="true"]';
const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/** N adds a transaction; / searches them. Off while typing or while a dialog or menu is open. */
export function useShortcuts() {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest(TYPING)) return;
      if (document.querySelector(OVERLAY)) return;
      if (e.key.toLowerCase() === 'n' && pathname !== '/add-transaction') {
        e.preventDefault();
        navigate('/add-transaction');
      } else if (e.key === '/') {
        e.preventDefault();
        const search = document.getElementById('transaction-search');
        if (search) search.focus();
        else navigate('/transactions', { state: { focusSearch: true } });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, pathname]);
}
