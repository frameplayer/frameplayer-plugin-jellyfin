<script lang="ts">
  // The plugin's page in the player's settings: who is signed in and where, with "Sign out" opposite, and how
  // much a stream may weigh before the server converts it.
  import { t } from '@frameplayer/plugin';
  import { prefs, QUALITIES } from '../state/prefs.svelte';
  import { jf } from '../state/session.svelte';

  let leaving = $state(false);

  /** The choices by their weight in bits a second. */
  const names = $derived<Record<number, string>>({
    0: t('settings.quality_original'),
    40_000_000: t('settings.quality_40'),
    20_000_000: t('settings.quality_20'),
    10_000_000: t('settings.quality_10'),
    6_000_000: t('settings.quality_6'),
    3_000_000: t('settings.quality_3'),
    1_500_000: t('settings.quality_1_5'),
  });
  const choices = $derived(QUALITIES.map((bits) => ({ value: String(bits), label: names[bits] ?? String(bits) })));

  const server = $derived(jf.account?.serverName || jf.account?.server || '');

  async function signOut() {
    leaving = true;
    try {
      await jf.signOut();
    } finally {
      leaving = false;
    }
  }
</script>

{#if !jf.ready}
  <fp-spinner label={t('loading')} />
{:else}
  <fp-stack>
    {#if jf.signedIn && jf.account}
      <fp-row justify="between" align="center">
        <fp-stack gap="none" grow>
          <fp-text strong>{jf.account.userName}</fp-text>
          <fp-text>
            {jf.account.version ? t('settings.server_version', { server, version: jf.account.version }) : t('settings.server', { server })}
          </fp-text>
          <fp-text tone="muted" size="s">{jf.account.server}</fp-text>
        </fp-stack>
        <fp-button kind="danger" busy={leaving} onpress={signOut}>{t('settings.sign_out')}</fp-button>
      </fp-row>
      {#if !jf.allowed}
        <fp-text tone="warn">{t('settings.blocked')}</fp-text>
      {/if}
    {:else}
      <fp-text tone="muted">{t('settings.signed_out')}</fp-text>
    {/if}
    <fp-select label={t('settings.quality')} value={String(prefs.quality)} {choices} onchange={(e) => prefs.setQuality(Number(e.value))} />
    <fp-text tone="muted" size="s">{t('settings.quality_hint')}</fp-text>
  </fp-stack>
{/if}
