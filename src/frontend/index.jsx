import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, SectionMessage, Stack, Text, useProductContext } from '@forge/react';
import { rovo } from '@forge/bridge';

// Must match the rovo:agent entry in manifest.yml.
const AGENT = { type: 'forge', agentKey: 'postmortem-agent', agentName: 'Postmortem Writer' };

const App = () => {
  const context = useProductContext();
  const issueKey = context?.extension?.issue?.key;

  // Result of rovo.isEnabled(): 'checking' | 'enabled' | 'disabled' | 'error'.
  const [rovoState, setRovoState] = useState('checking');
  const [errorText, setErrorText] = useState(null);

  useEffect(() => {
    rovo
      .isEnabled()
      .then((enabled) => setRovoState(enabled ? 'enabled' : 'disabled'))
      .catch((error) => {
        // Keep the reason visible: "check failed" and "Rovo off" need different fixes.
        setRovoState('error');
        setErrorText(String(error?.message || error));
      });
  }, []);

  const openAgent = async () => {
    try {
      setErrorText(null);
      await rovo.open({ ...AGENT, prompt: `Write a postmortem for incident ${issueKey}` });
    } catch (error) {
      setErrorText(`Could not open Rovo: ${error?.message || error}`);
    }
  };

  return (
    <Stack space="space.150">
      <Text>Draft a blameless postmortem from this issue's history, comments and linked issues, then publish it to Confluence.</Text>

      {rovoState === 'disabled' && (
        <SectionMessage appearance="warning" title="Rovo reports it is not enabled here">
          <Text>Rovo must be active for Jira on this site. You can still try the button below.</Text>
        </SectionMessage>
      )}
      {errorText && (
        <SectionMessage appearance="error" title="Rovo error">
          <Text>{errorText}</Text>
        </SectionMessage>
      )}

      <Button appearance="primary" isDisabled={!issueKey || rovoState === 'checking'} onClick={openAgent}>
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
