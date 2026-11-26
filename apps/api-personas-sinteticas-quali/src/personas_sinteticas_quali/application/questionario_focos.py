"""Os quatro focos de pesquisa do setup da Quali e o que cada um pede do roteiro.

Fonte: a revisão metodológica de 19/05/2026 ("Criar perguntas (NOVO)"). O foco
decide o PROCESSO: validação (percepção de marca, proposta de valor) adapta um
template fixo em uma chamada; exploratório (comportamento de consumo, exploração
livre) gera perguntas de pesquisa, agrupa em tópicos e só então monta o guia.

A chave é o que o front envia; o nome é o que entra no prompt. "Exploração
livre" é o "Outros" do documento, e "proposta de valor" é o "Teste de Proposta
de Valor / Conceito".
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Optional

FocoPesquisa = Literal[
    "percepcao_marca",
    "proposta_valor",
    "comportamento_consumo",
    "exploracao_livre",
]

Processo = Literal["validacao", "exploratorio"]


@dataclass(frozen=True)
class Foco:
    nome: str
    processo: Processo
    explicacao: str
    # Exploratório: perguntas de exemplo (referência de estilo). Validação: o
    # template cujos blocos o guia mantém.
    referencia: str


_EXPLICACAO_MARCA = (
    "A pesquisa de Percepção de Marca é uma investigação profunda sobre a \"rede de associações\" "
    "que o consumidor mantém na memória. Ela busca mapear o efeito diferencial que o conhecimento "
    "de uma marca exerce sobre a resposta do indivíduo. O objetivo é entender não apenas o que a "
    "marca \"é\" (funcionalidade), mas o que ela \"significa\" (identidade) e como ela se "
    "\"relaciona\" com o indivíduo. Na abordagem qualitativa, o estudo funciona como uma "
    "exploração semântica e simbólica, utilizando técnicas de sondagem (probing) para extrair "
    "motivações e sentimentos subjacentes que muitas vezes não são verbalizados espontaneamente. "
    "O encaminhamento permite identificar gaps entre a identidade desejada pela empresa e a "
    "imagem real percebida pelo mercado."
)

_TEMPLATE_MARCA = """\
Bloco: Saliência e Presença Mental (Identidade)
Objetivo: Medir a profundidade e a amplitude da consciência da marca e os gatilhos de uso.
- Quando você pensa em [Categoria de Produto/Serviço], quais marcas vêm à sua mente primeiro? Por quê?
- Em que momentos ou situações específicas do seu dia você sente que a [Marca X] "aparece" como uma opção?
- Se você tivesse que explicar para alguém que nunca ouviu falar dela, o que a [Marca X] faz de fato?
- Quais necessidades ou problemas você sente que são "propriedade exclusiva" da [Marca X] na sua rotina?

Bloco: Significado e Performance (Atributos e Benefícios)
Objetivo: Explorar a rota racional de desempenho através da técnica de Laddering.
- Quais são as características físicas ou funções da [Marca X] que você nota primeiro?
- O que essa característica proporciona para você na prática?
- E por que ter esse [Resultado/Consequência] é importante para o tipo de pessoa que você é?
- O que a [Marca X] oferece que você sente que não encontraria em nenhuma outra marca do mercado hoje?
- Como você avalia a [Marca X] em termos de confiabilidade e durabilidade em comparação com a [Marca Y]?

Bloco: Personalidade e Imaginário (A Marca como Pessoa)
Objetivo: Humanizar a marca e mapear traços de personalidade e perfil de usuário.
- Se a [Marca X] fosse uma pessoa, como ela seria? (Imagine idade, estilo de vestir, jeito de falar e valores centrais)
- Essa "pessoa" seria alguém que gosta de correr riscos ou alguém que prefere a segurança e a tradição?
- Em que tipo de evento social ou ambiente você encontraria essa marca e quem estaria conversando com ela?
- Que tipo de pessoa você imagina que é o "fã número 1" ou o usuário típico desta marca? O que essa pessoa valoriza na vida?
- Quais causas sociais ou comportamentos você acha que combinam perfeitamente com essa "pessoa"? E quais seriam absolutamente inaceitáveis para ela?

Bloco: Respostas e Sentimentos (O Coração da Marca)
Objetivo: Acessar reações emocionais viscerais e julgamentos de valor.
- Como você se sente emocionalmente quando utiliza os produtos/serviços da [Marca X] em comparação com a [Marca Y]?
- O que você esperava da [Marca X] antes de conhecê-la e o que você pensa sobre a credibilidade dela hoje?
- Se a [Marca X] tivesse um cheiro, uma cor ou uma textura, como você os descreveria para expressar o que sente por ela?
- Existe algo na [Marca X] que te faz sentir mais seguro, importante ou "parte de algo", mesmo que seja difícil de admitir?

Bloco: Ressonância e Análise Simbólica (Vínculo)
Objetivo: Medir o nível de lealdade ativa e o valor da marca no cenário de ausência.
- Se a [Marca X] deixasse de existir amanhã, o que exatamente faria mais falta na sua rotina? Como seria o seu dia sem ela?
- Você diria que é leal a esta marca a ponto de fazer um esforço extra (como ir a outra loja ou esperar um prazo maior) para tê-la?
- Você sente que faz parte de uma "comunidade" ou que compartilha algo especial com outras pessoas que também usam [Marca X]?
- Qual é a história principal que você conta para seus amigos quando recomenda (ou critica) a [Marca X]?
"""

_EXPLICACAO_PROPOSTA = (
    "O Teste de Conceito é uma investigação qualitativa sobre a relevância e o potencial de uma "
    "ideia, serviço ou produto em estágio de desenvolvimento. O objetivo é entender como essa "
    "proposta \"aterrissa\" na realidade do interlocutor, avaliando não apenas a clareza da "
    "mensagem, mas a conexão com as necessidades e expectativas do usuário. O processo se dá "
    "através da apresentação da ideia central, seguida de uma escuta ativa para captar as "
    "interpretações do entrevistado. O estudo é encaminhado para descobrir potenciais de adoção, "
    "barreiras invisíveis e sugestões de evolução, tratando o conceito como um organismo vivo que "
    "pode ser moldado pelo feedback."
)

_TEMPLATE_PROPOSTA = """\
Bloco: Problem-Solution Fit
Objetivo: Validar se as dores que a solução se propõe a resolver são latentes e relevantes para o público-alvo.
- Como você descreveria sua rotina hoje em relação a [Atividade Central] e quais são os momentos de maior fricção?
- Quando você enfrenta o [Problema X], qual é o impacto direto (financeiro, emocional ou de tempo) que isso causa no seu [Objetivo Principal]?
- O que você já tentou fazer para resolver [Dores Mapeadas] e por que as soluções atuais ainda deixam a desejar?
- Se você pudesse eliminar apenas uma etapa do processo de [Tarefa/Processo], qual seria a escolhida e o que mudaria na sua vida/negócio?

Bloco: Utilidade
Objetivo: Avaliar como o público acredita que a solução e suas funcionalidades impactam sua performance.
- [Explicação do Conceito/Funcionalidade/Mecanismo da Solução]. Qual a sua percepção sobre esta solução?
- Ao observar como o [Nome da Solução/Conceito] funciona, de que maneira você visualiza isso impactando seu dia a dia?
- Comparando com a forma que você resolve isso hoje, como você acredita que seu esforço muda usando o [Nome da Solução/Conceito]?
- Qual parte do [Modelo de Negócio/Processo da Solução] pode ter mais impacto para você atingir seu [Resultado Esperado]?
- Em que medida você sente que essa solução te dá mais controle ou autonomia sobre [Variável Crítica: ex: preços, tempo, dados]?

Bloco: Intenção de Adoção
Objetivo: Identificar gatilhos de uso, disposição para adotar e as barreiras de entrada.
- O que seria determinante para você começar a usar o [Nome da Solução/Conceito] agora mesmo?
- O que parece "bom demais para ser verdade" ou gera desconfiança quando você olha para essa proposta de [Valor Central]?
- Para você adotar o [Nome da Solução/Conceito], do que você teria que abrir mão ou o que teria que mudar na sua forma atual de trabalhar/viver?
- Imagine que você decidiu não usar essa solução. Qual seria o principal motivo para essa desistência?

Bloco: Valor Agregado
Objetivo: Avaliar a percepção de benefício superior e impactos de longo prazo (além do funcional).
- Além de resolver o [Problema Imediato], que outros ganhos indiretos você percebe ao utilizar uma solução como esta?
- Como o uso frequente do [Nome da Solução/Conceito] alteraria a sua percepção de sucesso em relação a [Área do Projeto] daqui a um ano?
- Se o [Benefício Principal] fosse alcançado, como isso mudaria a forma como você é visto pelos seus [Clientes/Pares/Concorrentes]?
- Onde o [Nome da Solução/Conceito] se encaixa na sua lista de prioridades estratégicas para os próximos meses: é um "desejável" ou um "indispensável"? Por quê?
"""

_EXPLICACAO_CONSUMO = (
    "Este tipo de pesquisa dedica-se a investigar as dinâmicas, os contextos e as lógicas que "
    "regem a interação das pessoas com uma categoria, produto ou conteúdo. O objetivo é desvendar "
    "o \"fio invisível\" que conecta o surgimento de uma necessidade à ação final e ao que acontece "
    "depois dela. Funciona através do estímulo ao relato detalhado de experiências reais, "
    "permitindo que o entrevistado descreva o cenário, as influências e os sentimentos envolvidos. "
    "Na prática qualitativa, o encaminhamento busca identificar padrões de uso e gatilhos de "
    "decisão dentro da jornada, oferecendo uma visão holística sobre como aquele consumo se insere "
    "na vida e na rotina do indivíduo."
)

_EXEMPLOS_CONSUMO = """\
1. Conte-me sobre a última vez que você precisou de [Categoria/Serviço]. Como foi desde o momento em que percebeu a necessidade até a solução?
2. O que geralmente acontece no seu dia ou na sua vida que faz você buscar por [Produto/Serviço]?
3. Onde você costuma buscar informações quando precisa resolver [Problema X]? O que você prioriza nessa busca?
4. Em que situações específicas você utiliza o [Produto]? Onde você está e quem costuma estar com você?
5. Qual é a parte mais chata ou difícil de [Processo/Tarefa] hoje em dia? Por quê?
6. Quem são as pessoas que você consulta ou cujas opiniões você considera antes de tomar essa decisão?
7. Depois que você termina de usar [Produto/Serviço], qual é o sentimento que fica? O que acontece logo em seguida?
8. Como esse consumo se encaixa na sua rotina? É algo planejado ou acontece por impulso?
9. Quando o [Produto/Serviço] que você usa falha, o que você faz para resolver o problema na hora?
"""

_EXPLICACAO_LIVRE = (
    "Este tipo de estudo é uma investigação aberta desenhada para explorar temas, problemas ou "
    "oportunidades que ainda não possuem contornos definidos. O objetivo principal é realizar uma "
    "imersão no universo do público-alvo para descobrir o que é relevante para ele, identificando "
    "desejos, tensões e necessidades que podem guiar o desenvolvimento de um projeto. Na prática, "
    "esse estudo funciona como uma sondagem de campo, onde o tema central serve como ponto de "
    "partida, mas não limita o horizonte da conversa. Na abordagem qualitativa, o encaminhamento é "
    "focado na escuta ativa e na construção conjunta, permitindo que o entrevistado traga à tona "
    "insights inesperados. É o formato ideal para quando se busca \"entender o terreno\" antes de "
    "aprofundar em uma estratégia específica, transformando o depoimento livre do consumidor em "
    "insumo estratégico bruto."
)

_EXEMPLOS_LIVRE = """\
1. Poderia me contar um pouco sobre como é a sua relação hoje com [Tema/Área do Projeto]?
2. Quando você pensa em [Assunto central], qual é a primeira coisa que vem à sua mente e por quê?
3. Qual é o seu maior desafio ou frustração atualmente quando o assunto é [Área de investigação]?
4. Se você pudesse mudar ou criar algo para facilitar sua vida em relação a [Problema/Contexto], o que seria?
5. Hoje, como você lida com [Situação X] e o que você sente que ainda falta nas soluções que você conhece?
6. Conte-me sobre uma experiência recente (positiva ou negativa) que você teve com [Tema]. O que mais te marcou nesse episódio?
7. O que é mais importante para você quando decide dedicar seu tempo ou dinheiro a [Categoria/Atividade]?
8. Se você fosse descrever o cenário ideal para [Objetivo do Projeto], como ele seria e o que não poderia faltar de jeito nenhum?
9. Quais são as pequenas coisas do dia a dia que te fazem sentir que [Problema/Necessidade] foi bem resolvido?
10. Existe algo sobre [Tema/Área] que ninguém costuma perguntar, mas que você acha fundamental que as empresas ou marcas entendam?
"""

FOCOS: dict[str, Foco] = {
    "percepcao_marca": Foco(
        "Percepção de Marca (Brand Perception)", "validacao", _EXPLICACAO_MARCA, _TEMPLATE_MARCA
    ),
    "proposta_valor": Foco(
        "Teste de Proposta de Valor / Conceito", "validacao", _EXPLICACAO_PROPOSTA, _TEMPLATE_PROPOSTA
    ),
    "comportamento_consumo": Foco(
        "Comportamento de Consumo (Consumer Insights)", "exploratorio", _EXPLICACAO_CONSUMO, _EXEMPLOS_CONSUMO
    ),
    "exploracao_livre": Foco(
        "Exploração livre", "exploratorio", _EXPLICACAO_LIVRE, _EXEMPLOS_LIVRE
    ),
}


def obter_foco(chave: Optional[str]) -> Optional[Foco]:
    """O foco da chave, ou None para o roteiro genérico de antes dos focos."""
    return FOCOS.get(chave) if chave else None
