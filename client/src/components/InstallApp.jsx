import { useEffect, useState } from 'react';

export function InstallApp() {
    const [prompt, setPrompt] = useState(null);
    const [showIos, setShowIos] = useState(false);
    const [instructions, setInstructions] = useState(false);

    useEffect(() => {
        const installed = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
        if (!installed && /iPhone|iPad|iPod/.test(navigator.userAgent)) setShowIos(true);
        const onPrompt = (event) => {
            event.preventDefault();
            setPrompt(event);
        };
        const onInstalled = () => { setPrompt(null); setShowIos(false); };
        window.addEventListener('beforeinstallprompt', onPrompt);
        window.addEventListener('appinstalled', onInstalled);
        return () => {
            window.removeEventListener('beforeinstallprompt', onPrompt);
            window.removeEventListener('appinstalled', onInstalled);
        };
    }, []);

    if (!prompt && !showIos) return null;
    const install = async () => {
        if (prompt) {
            await prompt.prompt();
            setPrompt(null);
        } else {
            setInstructions(true);
        }
    };
    return <div className="fixed bottom-20 md:bottom-4 right-4 z-40 max-w-xs rounded-xl border border-blue-100 bg-white p-3 shadow-lg text-sm">
        {instructions ? <p>In Safari, tap Share, then Add to Home Screen.</p> :
            <button type="button" onClick={install} className="font-semibold text-blue-700">Install Anmol Studio</button>}
        <button type="button" onClick={() => { setPrompt(null); setShowIos(false); }} aria-label="Dismiss install option" className="ml-3 text-charcoal-500">×</button>
    </div>;
}
