import * as core from '@actions/core';

async function post(baseUrl: string, path: string, apiKey: string, body: unknown): Promise<any> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${path} failed (${res.status}): ${text}`);
  }
  return res.json();
}

async function run(): Promise<void> {
  try {
    const apiKey = core.getInput('api-key', { required: true });
    const namespaceId = core.getInput('namespace-id', { required: true });
    const content = core.getInput('content', { required: true });
    const sourceType = core.getInput('source-type') || 'github_action';
    const shouldVerify = core.getInput('verify') !== 'false';
    const baseUrl = core.getInput('base-url') || 'https://api.verifiedstate.ai';

    // 1. Ingest
    core.info('Ingesting content...');
    const ingestResult = await post(baseUrl, '/ingest', apiKey, {
      namespace_id: namespaceId,
      content,
      source_type: sourceType,
    });
    core.setOutput('artifact-id', ingestResult.artifact_id);
    core.info(`Artifact created: ${ingestResult.artifact_id} (${ingestResult.span_count} spans)`);

    // 2. Extract
    core.info('Extracting assertions...');
    const extractResult = await post(baseUrl, '/extract', apiKey, {
      namespace_id: namespaceId,
      artifact_id: ingestResult.artifact_id,
    });
    core.setOutput('assertion-ids', extractResult.assertion_ids.join(','));
    core.info(`Extracted ${extractResult.assertions_created} assertions`);

    // 3. Verify (optional)
    if (shouldVerify && extractResult.assertion_ids.length > 0) {
      core.info('Verifying assertions...');
      const receiptIds: string[] = [];
      let verifiedCount = 0;

      for (const assertionId of extractResult.assertion_ids) {
        const verifyResult = await post(baseUrl, '/verify', apiKey, {
          assertion_id: assertionId,
          namespace_id: namespaceId,
        });
        receiptIds.push(verifyResult.receipt_id);
        if (verifyResult.status === 'verified' || verifyResult.status === 'provisionally_verified') {
          verifiedCount++;
        }
        core.info(`  ${assertionId.slice(0, 8)}... → ${verifyResult.status} (${verifyResult.final_confidence})`);
      }

      core.setOutput('receipt-ids', receiptIds.join(','));
      core.setOutput('verified-count', verifiedCount.toString());
      core.info(`Verified: ${verifiedCount}/${extractResult.assertion_ids.length}`);
    }

    core.info('Done. Decision traces captured.');
  } catch (error) {
    core.setFailed(`Action failed: ${(error as Error).message}`);
  }
}

run();
