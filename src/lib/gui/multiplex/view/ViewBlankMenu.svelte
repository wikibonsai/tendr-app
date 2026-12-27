<div class="blank-view">
  <p class="message">Open a file to get started</p>
  <p class="hint">Use the file tree or press <kbd>Cmd+K</kbd> to search</p>
</div>

<style>
  .blank-view {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100%;
    width: 100%;
    color: var(--wb-accent-text-color);
  }

  .message {
    font-size: 1em;
    margin: 0 0 8px;
  }

  .hint {
    font-size: 0.8em;
    margin: 0;
  }

  kbd {
    background-color: var(--wb-accent-color-light);
    border: 1px solid var(--wb-accent-color-dark);
    border-radius: 3px;
    padding: 1px 5px;
    font-family: inherit;
    font-size: 0.9em;
  }
</style>
