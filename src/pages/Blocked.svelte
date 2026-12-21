<script lang="ts">
  // The viewer is signed in, but took the server's address back in the player's settings: nothing of the server
  // can be shown until they allow it again. A yes to the player's question starts the plugin again.
  import { t } from '@frameplayer/plugin';
  import type { PageProps } from '../state/nav.svelte';
  import { jf, whyRefused } from '../state/session.svelte';

  let { place }: { place: PageProps['place'] } = $props();

  let asking = $state(false);
  let leaving = $state(false);
  let error = $state('');

  const address = $derived(jf.account?.server ?? '');

  $effect(() => place.title(t('section.library')));

  async function allow() {
    error = '';
    asking = true;
    try {
      // A yes starts the plugin again, and nothing comes back.
      if (!(await jf.allowAgain())) error = t('error.not_allowed');
    } catch {
      // The name is not found, or leads out of the home network.
      error = whyRefused(address);
    } finally {
      asking = false;
    }
  }

  async function signOut() {
    leaving = true;
    try {
      await jf.signOut();
    } finally {
      leaving = false;
    }
  }
</script>

<fp-message
  kind="warn"
  icon="warn"
  title={t('blocked.title', { server: jf.account?.serverName || address })}
  text={t('blocked.text', { address })}
>
  {#if error}<fp-text tone="error">{error}</fp-text>{/if}
  <fp-row justify="center">
    <fp-button kind="primary" busy={asking} disabled={leaving} onpress={allow}>{t('blocked.allow')}</fp-button>
    <fp-button busy={leaving} disabled={asking} onpress={signOut}>{t('blocked.sign_out')}</fp-button>
  </fp-row>
</fp-message>
