// Micrófono de la app HypokratIA (?modo=app): debe cargarse antes que la app
import './asistentes/comun/vozApp.js';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
