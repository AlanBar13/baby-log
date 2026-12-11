<script lang="ts">
  import { t } from '../i18n/es-MX';
  import { getRepo } from '../repo';

  let { id }: { id: string } = $props();
  let url = $state('');
  $effect(() => {
    let dead = false;
    let made = '';
    void getRepo().then((r) => r.getPhoto(id)).then((b) => {
      if (b && !dead) url = made = URL.createObjectURL(b);
    });
    return () => { dead = true; if (made) URL.revokeObjectURL(made); };
  });
</script>

{#if url}<img src={url} alt={t('tl.thumb')} />{/if}

<style>
  img { width: 3rem; height: 3rem; object-fit: cover; border-radius: var(--radius-sm); }
</style>
