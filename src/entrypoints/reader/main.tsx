import React from 'react';
import { createRoot } from 'react-dom/client';
import { ReaderView } from '../../components/ReaderView';
import '../../theme/tokens.css';
import '../../theme/reader.css';

createRoot(document.getElementById('app')!).render(<React.StrictMode><ReaderView /></React.StrictMode>);
