# n8n de Ingeref para Railway. Version fijada: la misma con la que se probaron los workflows.
FROM n8nio/n8n:2.50.17

USER root
COPY workflows/agente.json workflows/recontactos.json workflows/alerta-de-errores.json /ingeref/workflows/
COPY arranque.sh /ingeref/arranque.sh
RUN chmod +x /ingeref/arranque.sh && chown -R node:node /ingeref
USER node

ENTRYPOINT ["tini", "--", "/ingeref/arranque.sh"]
