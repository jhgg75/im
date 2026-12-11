param([int]$AppProcessId, [string]$Label)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$ui = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]
$processFilter = [System.Windows.Automation.PropertyCondition]::new($ui::ProcessIdProperty, $AppProcessId)
$labelFilter = [System.Windows.Automation.PropertyCondition]::new($ui::NameProperty, $Label)
$typeFilter = [System.Windows.Automation.PropertyCondition]::new($ui::ControlTypeProperty, [System.Windows.Automation.ControlType]::MenuItem)
$menuItem = [System.Windows.Automation.AndCondition]::new($typeFilter, $labelFilter)
$deadline = [DateTime]::UtcNow.AddSeconds(10)
do {
    foreach ($window in $ui::RootElement.FindAll($scope::Children, $processFilter)) {
        $item = $window.FindFirst($scope::Descendants, $menuItem)
        if ($null -ne $item -and $item.Current.IsEnabled -and -not $item.Current.IsOffscreen) {
            $item.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
            return
        }
    }
    Start-Sleep -Milliseconds 100
} while ([DateTime]::UtcNow -lt $deadline)
throw 'The test window did not show its native Paste menu item.'
