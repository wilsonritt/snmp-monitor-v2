import { useState, useEffect } from 'react'

interface Props {
  onVerified: () => void
}

export function CaptchaGate({ onVerified }: Props) {
  const [challengeId, setChallengeId] = useState('')
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const loadChallenge = () => {
    fetch('/api/captcha')
      .then((r) => r.json())
      .then(({ id, question }: { id: string; question: string }) => {
        setChallengeId(id)
        setQuestion(question)
        setAnswer('')
      })
  }

  useEffect(loadChallenge, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/captcha/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: challengeId, answer: Number(answer) }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError('Resposta incorreta. Tente novamente.')
        loadChallenge()
      } else {
        sessionStorage.setItem('captcha-token', data.token)
        onVerified()
      }
    } catch {
      setError('Erro de rede.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="captcha-gate">
      <div className="captcha-card">
        <p className="logo" style={{ marginBottom: 20 }}>SNMP Monitor</p>
        <p className="captcha-instruction">Resolva para continuar:</p>
        <p className="captcha-question">{question || '...'}</p>
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input
            type="number"
            className="captcha-input"
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="Resposta"
            autoFocus
            autoComplete="off"
          />
          {error && <p className="captcha-error">{error}</p>}
          <button type="submit" className="btn-primary" disabled={loading || !answer}>
            {loading ? 'Verificando...' : 'Entrar'}
          </button>
        </form>
      </div>
    </div>
  )
}
