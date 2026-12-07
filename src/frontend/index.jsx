import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, SectionMessage, Stack, Text, useProductContext } from '@forge/react';
import { rovo } from '@forge/bridge';

// Must match the rovo:agent entry in manifest.yml.
const AGENT = { type: 'forge', agentKey: 'postmortem-agent', agentName: 'Postmortem Writer' };

const App = () => {
  const context = useProductContext();
  const issueKey = context?.extension?.issue?.key;

  // null = still checking, true/false = Rovo available on this site or not.
  const [rovoEnabled, setRovoEnabled] = useState(null);

  useEffect(() => {
    rovo.isEnabled().then(setRovoEnabled).catch(() => setRovoEnabled(false));
  }, []);

  const openAgent = () =>
    rovo.open({ ...AGENT, prompt: `Write a postmortem for incident ${issueKey}` });

  if (rovoEnabled === false) {
    return (
      <SectionMessage appearance="warning" title="Rovo is not enabled">
        <Text>Ask your site admin to turn on Rovo to generate postmortems.</Text>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.150">
      <Text>Draft a blameless postmortem from this issue's history, comments and linked issues, then publish it to Confluence.</Text>
      <Button appearance="primary" isDisabled={!issueKey || !rovoEnabled} onClick={openAgent}>
        Generate postmortem with Rovo
      </Button>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
