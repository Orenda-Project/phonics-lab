#!/usr/bin/env bash
# Build phonics-lab and publish it to the internal server on spark (private network only).
# One command after a model update:  ./scripts/fetch-models.sh && ./scripts/deploy-spark.sh
# First run also creates the self-signed cert, the password file and the @reboot cron line.
set -euo pipefail
cd "$(dirname "$0")/.."
REMOTE=spark; LIVE='~/kamal/phonics-model/live'; PORT=8747
npm run build
test -f dist/models/manifest.json && test -d dist/models/compare && ls dist/ort/*.wasm >/dev/null
ssh $REMOTE "mkdir -p $LIVE/phonics-lab"
rsync -a --delete dist/ $REMOTE:$LIVE/phonics-lab/
scp -q live/serve.py $REMOTE:$LIVE/serve.py
ssh $REMOTE "bash -s" <<REMOTE_SH
set -e
cd $LIVE
[ -f .htpass ] || { umask 077; python3 -c 'import secrets;print(secrets.token_urlsafe(12))' > .htpass; chmod 600 .htpass; }
if [ ! -f spark.crt ]; then
  TS=\$(tailscale status --json | python3 -c 'import sys,json;print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')
  IPS=\$(hostname -I | tr ' ' '\n' | grep -E '^(192\.168|10\.|100\.)' | sed 's/^/IP:/' | paste -sd,)
  openssl req -x509 -newkey rsa:2048 -nodes -days 825 -keyout spark.key -out spark.crt -subj "/CN=\$TS" -addext "subjectAltName=DNS:\$TS,\$IPS" 2>/dev/null
  chmod 600 spark.key
fi
CRON="@reboot sleep 60 && cd \$HOME/kamal/phonics-model/live && setsid nohup nice -n 10 python3 serve.py >> serve.log 2>&1 < /dev/null &"
if ! crontab -l 2>/dev/null | grep -q 'live && setsid nohup nice -n 10 python3 serve.py'; then
  crontab -l > crontab.bak.\$(date +%s) 2>/dev/null || true
  (crontab -l 2>/dev/null; echo "\$CRON") | crontab -
fi
REMOTE_SH
echo "files deployed. (Re)start the server only if serve.py changed or it is not running:"
echo "  ssh $REMOTE 'cd $LIVE && ss -ltn | grep :$PORT || (setsid nohup nice -n 10 python3 serve.py >> serve.log 2>&1 < /dev/null & disown)'"
