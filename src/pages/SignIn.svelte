<script lang="ts">
  // Signing in, in two steps: the server's address (the player asks the viewer before the plugin may reach it),
  // then the account on it, by name and password or by a Quick Connect code entered on another device.
  import { app, log, t } from '@frameplayer/plugin';
  import type { PageProps } from '../state/nav.svelte';
  import { jf } from '../state/session.svelte';

  let { place }: { place: PageProps['place'] } = $props();

  /** The address as it stands in the field: what was typed last, before or after the plugin started again. */
  let address = $state(jf.typed || jf.account?.server || '');
  let addressError = $state('');
  let error = $state('');
  let busy = $state(false);
  let quickStarting = $state(false);
  /** The address of the server's page the player did not open, for the code on the screen alone. */
  const unopened = $derived(jf.quick && jf.quickUnopened === jf.quick ? jf.quick.page : '');

  const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
  // The session says the same reason as the one it throws: under the field it is said once.
  const problem = $derived(jf.problem && jf.problem !== addressError && jf.problem !== error ? jf.problem : '');

  $effect(() => place.title(t('section.library')));

  async function connect({ values }: { values: Record<string, string | boolean> }) {
    addressError = '';
    busy = true;
    try {
      // When the player asks the viewer and they agree, the plugin starts again and this never answers.
      await jf.connect(String(values.address ?? address));
    } catch (e) {
      addressError = message(e);
    } finally {
      busy = false;
    }
  }

  async function signIn({ values }: { values: Record<string, string | boolean> }) {
    error = '';
    busy = true;
    try {
      await jf.signIn(values.username, values.password);
    } catch (e) {
      error = message(e);
    } finally {
      busy = false;
    }
  }

  async function quick() {
    error = '';
    quickStarting = true;
    try {
      await jf.startQuick();
    } catch (e) {
      error = message(e);
    } finally {
      quickStarting = false;
    }
  }

  /** The server's own page for the code, in the browser. A player that opens `https` alone refuses a home server's `http`. */
  async function openPage() {
    const asked = jf.quick;
    if (!asked) return;
    jf.quickUnopened = null;
    try {
      await app.openExternal(asked.page);
    } catch (e) {
      log.warn('quick connect page:', message(e));
      // Refused after the viewer went on to another code: that address is for the old one, and is not shown under it.
      jf.quickUnopened = asked;
    }
  }

  async function otherServer() {
    error = '';
    addressError = '';
    address = jf.account?.server ?? address;
    await jf.forgetServer();
  }
</script>

<fp-stack narrow>
  {#if jf.quick}
    <fp-heading>{t('quick.title')}</fp-heading>
    <fp-text tone="muted">{t('quick.text')}</fp-text>
    <fp-code value={jf.quick.code} label={t('quick.code')} />
    <fp-spinner label={t('quick.waiting')} />
    {#if unopened}
      <fp-text tone="muted">{t('quick.by_hand', { address: unopened })}</fp-text>
      <fp-copy value={unopened} label={t('quick.address')} />
    {/if}
    <fp-row gap="s">
      <fp-button kind="primary" icon="external" onpress={openPage}>{t('quick.open')}</fp-button>
      <fp-button onpress={() => jf.stopQuick()}>{t('quick.cancel')}</fp-button>
    </fp-row>
  {:else if jf.account && jf.allowed}
    <fp-heading>{t('signin.title', { server: jf.account.serverName || jf.account.server })}</fp-heading>
    <fp-text tone="muted">{jf.account.server}</fp-text>
    {#if problem}<fp-text tone="error">{problem}</fp-text>{/if}
    <fp-form label={t('signin.form')} {busy} error={error || undefined} onsubmit={signIn}>
      <!-- svelte-ignore a11y_autofocus -->
      <fp-input name="username" label={t('signin.username')} autofocus />
      <fp-input name="password" label={t('signin.password')} kind="password" />
      <fp-row gap="s">
        <fp-button submit kind="primary" {busy}>{t('signin.submit')}</fp-button>
        <fp-button busy={quickStarting} disabled={busy} onpress={quick}>{t('signin.quick')}</fp-button>
        <fp-button kind="quiet" disabled={busy} onpress={otherServer}>{t('signin.other_server')}</fp-button>
      </fp-row>
    </fp-form>
  {:else}
    <fp-heading>{t('signin.server_title')}</fp-heading>
    {#if problem}<fp-text tone="error">{problem}</fp-text>{/if}
    <fp-form label={t('signin.server_title')} busy={busy || jf.finding} onsubmit={connect}>
      <!-- svelte-ignore a11y_autofocus -->
      <fp-input
        name="address"
        label={t('signin.address')}
        kind="url"
        placeholder={t('signin.address_placeholder')}
        hint={t('signin.address_hint')}
        error={addressError || undefined}
        value={address}
        oninput={(e) => (address = e.value)}
        autofocus
      />
      <fp-row>
        <fp-button submit kind="primary" busy={busy || jf.finding}>{t('signin.next')}</fp-button>
      </fp-row>
    </fp-form>
  {/if}
</fp-stack>
