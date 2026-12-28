# The small server in front. Everything in it is built beforehand by scripts/deploy-front.sh.
FROM node:22-alpine
WORKDIR /app
COPY dist/front.mjs ./
COPY site ./site
COPY data/public ./data/public
USER node
CMD ["node", "--max-old-space-size=160", "front.mjs"]
