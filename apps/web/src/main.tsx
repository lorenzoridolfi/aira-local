import React from 'react'
import ReactDOM from 'react-dom/client'
import { GoogleOAuthProvider } from '@react-oauth/google'
import { GoogleReCaptchaProvider } from 'react-google-recaptcha-v3'
import App from './App'
import { ErrorBoundary } from '@aira/ui/components/error-boundary'
import { GOOGLE_CLIENT_ID, RECAPTCHA_SITE_KEY } from './lib/env'
import { registrarRecargaPorChunk } from './lib/chunk-reload'
import { AppErrorFallback } from './components/feedback/AppErrorFallback'
import './index.css'

// Antes do render: a primeira tela sob demanda já pode vir de um build antigo.
registrarRecargaPorChunk()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary
      fallback={<AppErrorFallback />}
      onError={(error, info) => console.error('ErrorBoundary capturou:', error, info.componentStack)}
    >
      <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
        {/*
          GoogleReCaptchaProvider injeta o script do reCAPTCHA v3 de forma lazy
          (scriptProps.defer) e expõe o hook useGoogleReCaptcha para os filhos.
          useEnterprise=false usa a API pública padrão (v3).
        */}
        <GoogleReCaptchaProvider
          reCaptchaKey={RECAPTCHA_SITE_KEY}
          scriptProps={{ defer: true }}
        >
          <App />
        </GoogleReCaptchaProvider>
      </GoogleOAuthProvider>
    </ErrorBoundary>
  </React.StrictMode>,
)
