import React from 'react';
import {createRoot} from 'react-dom/client';
import StationApp from './StationApp.jsx';
import './station.css';

createRoot(document.getElementById('station-root')).render(<React.StrictMode><StationApp/></React.StrictMode>);
