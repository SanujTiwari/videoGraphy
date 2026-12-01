import { useEffect, useState } from 'react';
import { apiRequest } from '../api';

export function useStudioSettings() {
    const [settings, setSettings] = useState(null);
    useEffect(() => {
        apiRequest('/studio/settings').then((data) => setSettings(data.settings)).catch((err) => {
            console.error('Could not load studio details:', err.message);
        });
    }, []);
    return settings;
}
