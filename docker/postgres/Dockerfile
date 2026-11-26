# pg18 = paridade com o RDS dev (aira-postgres-dev roda Postgres 18; dump de 18 não restaura em 16).
FROM pgvector/pgvector:pg18

COPY init/ /docker-entrypoint-initdb.d/
RUN chmod +x /docker-entrypoint-initdb.d/*.sh

EXPOSE 5432
