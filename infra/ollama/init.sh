#!/bin/sh
# Baixa os modelos base, cria os aliases do projeto e aquece os dois modelos.
# Aquecer = carregar o modelo na memória antes da primeira pergunta de verdade (o OLLAMA_KEEP_ALIVE o mantém carregado).
# Falha no aquecimento interrompe a subida: a API só sobe com os modelos prontos.
set -e
export OLLAMA_HOST=http://ollama:11434
ollama pull qwen3:4b-instruct
ollama pull granite-embedding:278m
ollama create getnet-chat -f /models/chat.Modelfile
ollama create getnet-embed -f /models/embed.Modelfile
ollama run --keepalive 24h getnet-embed "aquecimento" > /dev/null 2>&1 || { echo "falha ao aquecer getnet-embed"; exit 1; }
ollama run --keepalive 24h getnet-chat "responda ok" > /dev/null 2>&1 || { echo "falha ao aquecer getnet-chat"; exit 1; }
echo "models ready"
