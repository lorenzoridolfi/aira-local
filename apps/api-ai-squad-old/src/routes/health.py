from fastapi import APIRouter

router = APIRouter()


@router.get("/health")
def health():
    """Liveness. Só o status.

    ⚠ Devolvia `provider` e `model` (ex.: `azure` / `gpt-5.4`). É rota pública — o ALB a
    chama sem auth, e ela também responde em `/squad/health` — então isso publicava na
    internet qual fornecedor de LLM o serviço usa. Health check olha código HTTP, não
    corpo: nada aqui precisava do dado. Provider e modelo continuam no log de boot
    (`main.lifespan`), que é onde o operador os lê.
    """
    return {"status": "ok"}
