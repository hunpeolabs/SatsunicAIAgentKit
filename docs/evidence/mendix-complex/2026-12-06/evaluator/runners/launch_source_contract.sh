#!/bin/sh
node /bench/evaluator/runners/source-provider-tls.mjs &
provider_pid=$!
trap 'kill "$provider_pid" 2>/dev/null || true' EXIT
/bench/runtime-cache/jdk11-arm64/jdk-11.0.33.1+1/bin/java -Xmx1024m -Dfile.encoding=UTF-8 -Duser.timezone=UTC -Djavax.net.ssl.trustStore=/bench/evaluator/tls/truststore -Djavax.net.ssl.trustStorePassword=benchmark-local-only -jar /bench/runtime-cache/runtime8/8.18.1.13528/runtime/launcher/runtimelauncher.jar /bench/baseline-original/deployment
