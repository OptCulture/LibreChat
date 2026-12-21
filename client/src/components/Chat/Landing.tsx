import { useMemo, useCallback, useState, useEffect, useRef } from 'react';
import { HatGlasses } from 'lucide-react';
import { easings } from '@react-spring/web';
import { EModelEndpoint } from 'librechat-data-provider';
import { BirthdayIcon, TooltipAnchor, SplitText, useRemScale, cn } from '@librechat/client';
import type { ReactNode } from 'react';
import { useChatContext, useAgentsMapContext, useAssistantsMapContext } from '~/Providers';
import Description, { isHtmlDescription } from '~/components/ui/Description';
import { useGetEndpointsQuery, useGetStartupConfig } from '~/data-provider';
import { getIconEndpoint, getEntity, getModelSpec } from '~/utils';
import { useLocalize, useAuthContext, useGreeting } from '~/hooks';
import { useChatSettings } from '~/Providers/ChatSettingsContext';
import AgentContact from '~/components/Agents/AgentContact';
import ConvoIcon from '~/components/Endpoints/ConvoIcon';
import { announceGreetingSettled } from './welcome';

const iconContainerClassName = 'relative flex h-full items-center justify-center';
const containerClassName = `${iconContainerClassName} rounded-full bg-presentation text-text-primary`;
/** No frame: the avatar image keeps its own shape, with no fill or round crop. */
const plainImageClassName = '[&_img]:rounded-none [&_img]:bg-transparent [&_img]:object-contain';

/** The welcome icon's tile: a card with a brand glow around a 54px mark, or the 56px mark alone. */
const tileClassName = {
  framed:
    'bg-surface-card border-border-light shadow-brand-purple/15 relative flex size-16 items-center justify-center rounded-2xl border shadow-lg',
  plain: `relative flex size-14 items-center justify-center ${plainImageClassName}`,
} as const;

const markClassName = {
  framed: 'size-13.5 dark:after:shadow-none',
  plain: 'size-full',
} as const;

/** Stable references: fresh literals re-initialized SplitText's springs and
 * re-rendered every grapheme span on each Landing render. */
const greetingAnimationFrom = { opacity: 0, transform: 'translate3d(0,50px,0)' };
const greetingAnimationTo = { opacity: 1, transform: 'translate3d(0,0,0)' };

function getTextSizeClass(text: string | undefined | null) {
  if (!text) {
    return 'text-xl sm:text-2xl';
  }

  if (text.length < 56) {
    return 'text-2xl sm:text-4xl';
  }

  if (text.length < 70) {
    return 'text-xl sm:text-2xl';
  }

  return 'text-lg sm:text-base';
}

export default function Landing({
  centerFormOnLanding,
  starters,
  maximizeChatSpace = false,
}: {
  centerFormOnLanding: boolean;
  /** Conversation starters shown as cards under the greeting; the composer then docks below. */
  starters?: ReactNode;
  /** The full-width chat preference, so the cards keep the composer's width. */
  maximizeChatSpace?: boolean;
}) {
  const { conversation } = useChatContext();
  const agentsMap = useAgentsMapContext();
  const assistantMap = useAssistantsMapContext();
  const { data: startupConfig } = useGetStartupConfig();
  const { data: endpointsConfig } = useGetEndpointsQuery();
  const { user } = useAuthContext();
  const localize = useLocalize();
  const remScale = useRemScale();
  const { isTemporary } = useChatSettings();

  const [textHasMultipleLines, setTextHasMultipleLines] = useState(false);
  const [lineCount, setLineCount] = useState(1);
  const [contentHeight, setContentHeight] = useState(0);
  const contentRef = useRef<HTMLDivElement>(null);

  const endpointType = useMemo(() => {
    let ep = conversation?.endpoint ?? '';
    if (ep === EModelEndpoint.azureOpenAI) {
      ep = EModelEndpoint.openAI;
    }
    return getIconEndpoint({
      endpointsConfig,
      iconURL: conversation?.iconURL,
      endpoint: ep,
    });
  }, [conversation?.endpoint, conversation?.iconURL, endpointsConfig]);

  const { entity, isAgent } = getEntity({
    endpoint: endpointType,
    agentsMap,
    assistantMap,
    agent_id: conversation?.agent_id,
    assistant_id: conversation?.assistant_id,
  });

  const modelSpec = useMemo(
    () => getModelSpec({ specName: conversation?.spec, startupConfig }),
    [conversation?.spec, startupConfig],
  );

  const brandedSpecLabel = modelSpec?.showOnLanding ? modelSpec.label : '';
  const brandedSpecDescription = (modelSpec?.showOnLanding && modelSpec.description) || '';
  const isGreetingHeading = startupConfig?.interface?.landingHeading === 'greeting';
  /** Greeting mode drops the entity icon: the header selector already shows it. */
  const showIcon = isTemporary || !isGreetingHeading;
  /** `interface.landingIconFrame`: false leaves the icon's own art with nothing drawn behind it. */
  const framed = startupConfig?.interface?.landingIconFrame !== false;
  const iconContainer = framed ? containerClassName : iconContainerClassName;
  const name = isTemporary || isGreetingHeading ? '' : (entity?.name ?? brandedSpecLabel);
  const description = isTemporary
    ? localize('com_ui_temporary_description')
    : ((entity?.description || brandedSpecDescription || conversation?.greeting) ?? '');
  const descriptionIsHTML = isHtmlDescription(description);
  const selectedAgent =
    isAgent && conversation?.agent_id != null ? agentsMap?.[conversation.agent_id] : undefined;

  const customWelcome =
    typeof startupConfig?.interface?.customWelcome === 'string'
      ? startupConfig.interface.customWelcome
      : undefined;

  const scheduledGreeting = useGreeting(user?.name);

  /** The greeting animates a grapheme at a time; when the last one settles the
   * screen comes alive from that character (the composer takes focus, and a
   * welcome backdrop can answer) instead of the title simply stopping. Once per
   * visit: the title remounts when its text changes, such as an agent's name
   * arriving after the time-based greeting has settled, and the screen has
   * already come alive by then. */
  const settledAnnounced = useRef(false);
  const handleTitleSettled = useCallback(() => {
    if (settledAnnounced.current) {
      return;
    }
    const graphemes = contentRef.current?.querySelectorAll<HTMLElement>(
      '.split-parent .will-change-transform',
    );
    const lastGrapheme = graphemes?.[graphemes.length - 1];
    if (!lastGrapheme) {
      return;
    }
    settledAnnounced.current = true;
    const { left, top, width, height } = lastGrapheme.getBoundingClientRect();
    announceGreetingSettled(left + width / 2, top + height / 2);
  }, []);

  const handleLineCountChange = useCallback((count: number) => {
    setTextHasMultipleLines(count > 1);
    setLineCount(count);
  }, []);

  useEffect(() => {
    if (contentRef.current) {
      setContentHeight(contentRef.current.offsetHeight);
    }
  }, [lineCount, description, selectedAgent, remScale]);

  const getDynamicMargin = useMemo(() => {
    let margin = 'mb-0';

    if (lineCount > 2 || (description && description.length > 100)) {
      margin = 'mb-10';
    } else if (lineCount > 1 || (description && description.length > 0)) {
      margin = 'mb-6';
    } else if (textHasMultipleLines) {
      margin = 'mb-4';
    }

    if (contentHeight > 200) {
      margin = 'mb-16';
    } else if (contentHeight > 150) {
      margin = 'mb-12';
    }

    return margin;
  }, [lineCount, description, textHasMultipleLines, contentHeight]);

  const resolvedWelcome =
    customWelcome != null && user?.name
      ? customWelcome.replace(/{{user.name}}/g, user.name)
      : customWelcome;

  const greetingText = isTemporary
    ? localize('com_ui_temporary')
    : (resolvedWelcome ?? scheduledGreeting);

  const entityIcon = isTemporary ? (
    <div className={iconContainer}>
      <HatGlasses className="text-text-primary h-2/3 w-2/3" aria-hidden="true" />
    </div>
  ) : (
    <div className={cn(iconContainer, 'text-text-primary')}>
      <ConvoIcon
        agentsMap={agentsMap}
        assistantMap={assistantMap}
        conversation={conversation}
        endpointsConfig={endpointsConfig}
        containerClassName="flex size-full items-center justify-center"
        context="landing"
        className="h-2/3 w-2/3"
        size={54}
      />
    </div>
  );

  const birthdayIcon = startupConfig?.showBirthdayIcon ? (
    <TooltipAnchor
      className="absolute inset-e-2 bottom-[1.6875rem]"
      description={localize('com_ui_happy_birthday')}
      aria-label={localize('com_ui_happy_birthday')}
    >
      <BirthdayIcon />
    </TooltipAnchor>
  ) : null;

  if (starters != null) {
    const title = name || greetingText;
    return (
      <div className="flex h-full w-full flex-col items-center overflow-y-auto pt-30 pb-6">
        <div ref={contentRef} className="flex w-full flex-col items-center px-2">
          {showIcon && (
            <div className={framed ? tileClassName.framed : tileClassName.plain}>
              <div className={framed ? markClassName.framed : markClassName.plain}>
                {entityIcon}
              </div>
              {birthdayIcon}
            </div>
          )}
          {/* SplitText and Description inherit their type and color from these wrappers. */}
          <div className="text-text-primary font-display mt-2 text-center text-2xl leading-9 font-semibold">
            <SplitText
              key={`split-text-${title}${!name && user?.name ? '-user' : ''}`}
              text={title}
              delay={50}
              textAlign="center"
              animationFrom={greetingAnimationFrom}
              animationTo={greetingAnimationTo}
              easing={easings.easeOutCubic}
              threshold={0}
              rootMargin="0px"
              onLineCountChange={handleLineCountChange}
              onLetterAnimationComplete={handleTitleSettled}
            />
          </div>
          {description ? (
            <div className="animate-fadeIn text-text-secondary text-1sm mt-2 max-w-160 text-center leading-5.5 font-normal">
              <Description
                allowMedia
                description={description}
                className={
                  descriptionIsHTML ? '[&_img]:inline-block [&_img]:h-4 [&_img]:w-4' : undefined
                }
              />
            </div>
          ) : null}
          {/* The composer's own width at every breakpoint (see the composer frame), so the
              cards line up with it. */}
          <div
            className={cn(
              'mx-auto mt-12 w-full sm:px-2',
              maximizeChatSpace
                ? 'max-w-full'
                : 'sm:max-w-[min(48rem,100cqw_-_2rem)] xl:max-w-[min(56rem,100cqw_-_2rem)]',
            )}
          >
            {starters}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex h-full transform-gpu flex-col items-center justify-center pb-16 transition-all duration-200 ${centerFormOnLanding ? 'max-h-full sm:max-h-0' : 'max-h-full'} ${getDynamicMargin}`}
    >
      <div ref={contentRef} className="flex flex-col items-center gap-0 p-2">
        <div
          className={`flex ${textHasMultipleLines ? 'flex-col' : 'flex-col md:flex-row'} items-center justify-center gap-2`}
        >
          {showIcon && (
            <div
              className={`relative size-10 justify-center ${textHasMultipleLines ? 'mb-2' : ''}`}
            >
              <div
                className={
                  framed
                    ? 'avatar-stroke size-full rounded-full dark:after:shadow-none'
                    : `size-full ${plainImageClassName}`
                }
              >
                {isTemporary ? (
                  <div className={iconContainer}>
                    <HatGlasses className="text-text-primary h-2/3 w-2/3" aria-hidden="true" />
                  </div>
                ) : (
                  <ConvoIcon
                    agentsMap={agentsMap}
                    assistantMap={assistantMap}
                    conversation={conversation}
                    endpointsConfig={endpointsConfig}
                    containerClassName={iconContainer}
                    context="landing"
                    className="text-text-primary h-2/3 w-2/3"
                    size={41}
                  />
                )}
              </div>
              {startupConfig?.showBirthdayIcon && (
                <TooltipAnchor
                  className="absolute inset-e-2 bottom-[1.6875rem]"
                  description={localize('com_ui_happy_birthday')}
                  aria-label={localize('com_ui_happy_birthday')}
                >
                  <BirthdayIcon />
                </TooltipAnchor>
              )}
            </div>
          )}
          {name ? (
            <div className="flex flex-col items-center gap-0 p-2">
              <SplitText
                key={`split-text-${name}`}
                text={name}
                className={`${getTextSizeClass(name)} text-text-primary font-medium`}
                delay={50}
                textAlign="center"
                animationFrom={greetingAnimationFrom}
                animationTo={greetingAnimationTo}
                easing={easings.easeOutCubic}
                threshold={0}
                rootMargin="0px"
                onLineCountChange={handleLineCountChange}
                onLetterAnimationComplete={handleTitleSettled}
              />
            </div>
          ) : (
            <SplitText
              key={`split-text-${greetingText}${user?.name ? '-user' : ''}`}
              text={greetingText}
              className={`${getTextSizeClass(greetingText)} text-text-primary font-medium`}
              delay={50}
              textAlign="center"
              animationFrom={greetingAnimationFrom}
              animationTo={greetingAnimationTo}
              easing={easings.easeOutCubic}
              threshold={0}
              rootMargin="0px"
              onLineCountChange={handleLineCountChange}
              onLetterAnimationComplete={handleTitleSettled}
            />
          )}
        </div>
        <Description
          allowMedia
          description={description}
          className={
            descriptionIsHTML
              ? 'animate-fadeIn text-text-primary mt-4 flex max-w-md items-center justify-center gap-2 text-center text-sm font-normal [&_img]:inline-block [&_img]:h-4 [&_img]:w-4'
              : `animate-fadeIn mt-4 max-w-md text-center text-sm font-normal ${isTemporary ? 'text-text-secondary' : 'text-text-primary'}`
          }
        />
        {selectedAgent && !isTemporary && (
          <AgentContact
            agent={selectedAgent}
            className="animate-fadeIn mt-2 max-w-md justify-center text-center text-sm"
          />
        )}
      </div>
    </div>
  );
}
