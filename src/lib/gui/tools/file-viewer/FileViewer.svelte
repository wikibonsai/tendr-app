<script lang='ts'>
  import { getDocuments } from '$lib/gui/context';

  const documents = getDocuments();
  import { convertFileSrc } from '@tauri-apps/api/core';
  import { twine } from '@wikibonsai/synth-core';
  import { getSafeMediaSrc, type MediaSrc } from './file-viewer-media';

  interface Props {
    activeItemId: string;
  }

  let { activeItemId }: Props = $props();

  let filePath = $derived($documents[activeItemId]?.path || '');
  let mediaType = $derived(twine.getMediaType(filePath));

  let media: MediaSrc = $derived(getSafeMediaSrc(filePath, convertFileSrc));
  let src: string = $derived(media.src);

  let filename = $derived($documents[activeItemId]?.filename || 'Media');
  let ext = $derived((filePath.split('.').pop() || '').toLowerCase());
</script>

<div class="media-view">
  <div class="media-toolbar">
    <span class="media-filename">{filename}</span>
  </div>
  <div class="media-content">
    {#if media.reason}
      <p class="placeholder">{media.reason}</p>
    {:else if !src}
      <p class="placeholder">No media file loaded</p>
    {:else if mediaType === 'image'}
      <img class="media-image" {src} alt={filename} />
    {:else if mediaType === 'audio'}
      <audio class="media-audio" controls {src}>
        Your browser does not support the audio element.
      </audio>
    {:else if mediaType === 'video'}
      <!-- svelte-ignore a11y_media_has_caption -->
      <video class="media-video" controls {src}>
        Your browser does not support the video element.
      </video>
    {:else if mediaType === 'pdf'}
      <iframe class="media-pdf" {src} title={filename}></iframe>
    {:else}
      <p class="placeholder">Unsupported media type: {ext}</p>
    {/if}
  </div>
</div>

<style>
  .media-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    /* match the markdown editor content bg (light + dark) */
    background-color: var(--wb-editor-content-bg);
  }

  .media-toolbar {
    display: flex;
    align-items: center;
    padding: 4px 10px;
    border-bottom: 1px solid var(--wb-accent-color-light);
    flex-shrink: 0;
    min-height: 24px;
  }

  .media-filename {
    font-size: 0.8em;
    color: var(--wb-text-color);
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .media-content {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: auto;
    padding: 16px;
    min-height: 0;
  }

  .media-image {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    border-radius: 4px;
  }

  .media-audio {
    width: 80%;
    max-width: 500px;
  }

  .media-video {
    max-width: 100%;
    max-height: 100%;
    border-radius: 4px;
  }

  .media-pdf {
    width: 100%;
    height: 100%;
    border: none;
  }

  .placeholder {
    color: var(--wb-accent-text-color);
    font-size: 0.9em;
    font-style: italic;
  }
</style>
